import { readDiscovery, resolveNexusPaths } from '@nexus-ai/platform-windows';

/**
 * Chrome / Edge Native Messaging Host (length-prefixed JSON over stdin/stdout).
 * Allows only a strict allowlist of actions and forwards them to the local 127.0.0.1 Nexus service.
 */
function writeNativeMessage(obj: unknown): void {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  process.stdout.write(Buffer.concat([header, payload]));
}

async function handleMessage(msg: { action?: string; payload?: unknown }): Promise<unknown> {
  const paths = resolveNexusPaths();
  const discovery = readDiscovery(paths.discoveryFile);
  const port = discovery?.port ?? 47821;
  const baseUrl = `http://127.0.0.1:${port}`;

  if (msg.action === 'health') {
    const res = await fetch(`${baseUrl}/v1/health`);
    return res.json();
  }

  if (msg.action === 'request_pairing') {
    const res = await fetch(`${baseUrl}/v1/pairing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
      const parsed = JSON.parse(body) as { action?: string; payload?: unknown };
      void handleMessage(parsed)
        .then((result) => writeNativeMessage(result))
        .catch((err) => writeNativeMessage({ error: err instanceof Error ? err.message : 'BRIDGE_ERROR' }));
    } catch {
      writeNativeMessage({ error: 'INVALID_JSON' });
    }
  }
});
