import { WindowsCredentialVault, readDiscovery, resolveNexusPaths } from '@nexus-ai/platform-windows';

const origin = process.argv[2] ?? '';
const extensionId = /^chrome-extension:\/\/([a-p]{32})\/$/.exec(origin)?.[1];
if (!extensionId) throw new Error('Missing extension origin');
const EXTENSION_TOKEN_REF = 'native_host_' + extensionId;

function writeNativeMessage(obj: unknown): void {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  process.stdout.write(Buffer.concat([header, payload]));
}

async function handleMessage(msg: {
  action?: string;
  pairing_id?: string;
  prompt_id?: string;
  values?: Record<string, string>;
  payload?: unknown;
}): Promise<unknown> {
  const paths = resolveNexusPaths();
  const vault = new WindowsCredentialVault(paths.vault);
  const discovery = readDiscovery(paths.discoveryFile);
  const port = discovery?.port ?? 47821;
  const baseUrl = `http://127.0.0.1:${port}`;

  if (msg.action === 'health') {
    const res = await fetch(`${baseUrl}/v1/health`);
    const health = (await res.json()) as Record<string, unknown>;
    return { ...health, paired: Boolean(vault.getSecret(EXTENSION_TOKEN_REF)) };
  }

  if (msg.action === 'request_pairing') {
    const res = await fetch(`${baseUrl}/v1/pairing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msg.payload ?? {}),
    });
    return res.json();
  }

  if (msg.action === 'claim_pairing' && msg.pairing_id) {
    const res = await fetch(`${baseUrl}/v1/pairing/${encodeURIComponent(msg.pairing_id)}/claim`);
    const data = (await res.json()) as { status?: string; token?: string; client_id?: string };
    if (data.status === 'approved' && data.token) {
      vault.setSecret(EXTENSION_TOKEN_REF, data.token);
      return { status: 'approved', client_id: data.client_id };
    }
    return { status: data.status === 'approved' ? 'already_claimed' : data.status };
  }

  const token = vault.getSecret(EXTENSION_TOKEN_REF);
  if (!token) {
    return { error: 'NOT_PAIRED' };
  }

  if (msg.action === 'list_prompts') {
    const res = await fetch(`${baseUrl}/v1/prompts?shared_only=true`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      vault.deleteSecret(EXTENSION_TOKEN_REF);
      return { error: 'PAIRING_REVOKED' };
    }
    return res.json();
  }

  if (msg.action === 'render_prompt' && msg.prompt_id) {
    const res = await fetch(`${baseUrl}/v1/prompts/${encodeURIComponent(msg.prompt_id)}/render`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: msg.values ?? {} }),
    });
    return res.json();
  }

  if (msg.action === 'submit_observation') {
    const res = await fetch(`${baseUrl}/v1/observations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(msg.payload ?? {}),
    });
    return res.json();
  }

  return { error: 'ACTION_NOT_ALLOWED' };
}

let buffer = Buffer.alloc(0);

process.stdin.on('data', (chunk: Buffer) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const len = buffer.readUInt32LE(0);
    if (buffer.length < 4 + len) break;
    const body = buffer.subarray(4, 4 + len).toString('utf8');
    buffer = buffer.subarray(4 + len);
    try {
      const parsed = JSON.parse(body) as {
        action?: string;
        pairing_id?: string;
        prompt_id?: string;
        values?: Record<string, string>;
        payload?: unknown;
      };
      void handleMessage(parsed)
        .then((result) => writeNativeMessage(result))
        .catch(() => writeNativeMessage({ error: 'BRIDGE_ERROR' }));
    } catch {
      writeNativeMessage({ error: 'INVALID_JSON' });
    }
  }
});
