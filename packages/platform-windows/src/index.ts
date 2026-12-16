import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export interface NexusPaths {
  root: string;
  data: string;
  vault: string;
  runtime: string;
  artifacts: string;
  logs: string;
  backups: string;
  dbFile: string;
  discoveryFile: string;
}

export function resolveNexusPaths(customRoot?: string): NexusPaths {
  const base =
    customRoot ??
    process.env.NEXUS_AI_DATA_DIR ??
    (process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'NexusAI')
      : path.join(os.homedir(), '.nexus-ai'));

  const paths: NexusPaths = {
    root: base,
    data: path.join(base, 'data'),
    vault: path.join(base, 'vault'),
    runtime: path.join(base, 'runtime'),
    artifacts: path.join(base, 'artifacts'),
    logs: path.join(base, 'logs'),
    backups: path.join(base, 'backups'),
    dbFile: path.join(base, 'data', 'nexus.sqlite'),
    discoveryFile: path.join(base, 'runtime', 'service-discovery.json'),
  };

  for (const dir of [paths.root, paths.data, paths.vault, paths.runtime, paths.artifacts, paths.logs, paths.backups]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return paths;
}

export interface ServiceDiscoveryRecord {
  instance_id: string;
  protocol_version: number;
  host: string;
  port: number;
  pid: number;
  started_at: string;
}

export function writeDiscoveryAtomic(filePath: string, record: ServiceDiscoveryRecord): void {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function readDiscovery(filePath: string): ServiceDiscoveryRecord | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as ServiceDiscoveryRecord;
  } catch {
    return null;
  }
}

export function removeDiscovery(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup error on shutdown
  }
}

/**
 * Windows DPAPI CurrentUser secret protection.
 * Secrets are never stored in the SQLite business database; only opaque vault refs are stored.
 */
export class WindowsCredentialVault {
  constructor(private readonly vaultDir: string) {
    fs.mkdirSync(vaultDir, { recursive: true });
  }

  private secretPath(ref: string): string {
    const safe = ref.replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(this.vaultDir, `${safe}.dpapi`);
  }

  setSecret(ref: string, plaintext: string): void {
    const target = this.secretPath(ref);
    if (process.platform === 'win32') {
      const b64 = Buffer.from(plaintext, 'utf8').toString('base64');
      const script = [
        'Add-Type -AssemblyName System.Security',
        '$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())',
        '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
        '[Convert]::ToBase64String($enc)',
      ].join('; ');
      const protectedB64 = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        input: b64,
        encoding: 'utf8',
        windowsHide: true,
      }).trim();
      fs.writeFileSync(target, protectedB64, { encoding: 'utf8', mode: 0o600 });
      return;
    }
    throw new Error('DPAPI credential vault is only supported on Windows in V0.1');
  }

  getSecret(ref: string): string | null {
    const target = this.secretPath(ref);
    if (!fs.existsSync(target)) return null;
    const protectedB64 = fs.readFileSync(target, 'utf8').trim();
    if (!protectedB64) return null;
    if (process.platform === 'win32') {
      const script = [
        'Add-Type -AssemblyName System.Security',
        '$enc = [Convert]::FromBase64String([Console]::In.ReadToEnd())',
        '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
        '[Convert]::ToBase64String($dec)',
      ].join('; ');
      const plainB64 = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        input: protectedB64,
        encoding: 'utf8',
        windowsHide: true,
      }).trim();
      return Buffer.from(plainB64, 'base64').toString('utf8');
    }
    throw new Error('DPAPI credential vault is only supported on Windows in V0.1');
  }

  deleteSecret(ref: string): void {
    const target = this.secretPath(ref);
    if (fs.existsSync(target)) fs.unlinkSync(target);
  }
}
