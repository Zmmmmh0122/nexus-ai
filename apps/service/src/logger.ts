import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { credentialPattern, type LogEntry } from '@nexus-ai/contracts';

const SENSITIVE_KEY_PATTERN = /(token|secret|key|password|authorization|cookie|credential)/i;

export function redactValue(value: unknown, shouldRedact: boolean): unknown {
  if (typeof value === 'string') {
    if (credentialPattern.test(value) || value.startsWith('nx_') || value.startsWith('sk-')) {
      return '[REDACTED]';
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, shouldRedact));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const privateContext = shouldRedact && /path|prompt|content|goal|email/i.test(k);
      out[k] = SENSITIVE_KEY_PATTERN.test(k) || privateContext ? '[REDACTED]' : redactValue(v, shouldRedact);
    }
    return out;
  }
  return value;
}

export class NexusLogger {
  private readonly buffer: LogEntry[] = [];
  private readonly maxBuffer = 300;
  private readonly logFile: string;
  private redactEnabled = true;

  constructor(logDir: string) {
    fs.mkdirSync(logDir, { recursive: true });
    this.logFile = path.join(logDir, 'service.jsonl');
  }

  setRedactEnabled(enabled: boolean): void {
    this.redactEnabled = enabled;
  }

  log(
    level: LogEntry['level'],
    component: string,
    message: string,
    opts?: { request_id?: string; meta?: Record<string, unknown> },
  ): LogEntry {
    const entry: LogEntry = {
      id: `log_${crypto.randomBytes(6).toString('hex')}`,
      timestamp: new Date().toISOString(),
      level,
      component,
      message: String(redactValue(message, this.redactEnabled)),
      ...(opts?.request_id ? { request_id: opts.request_id } : {}),
      ...(opts?.meta
        ? { meta: redactValue(opts.meta, this.redactEnabled) as Record<string, unknown> }
        : {}),
    };

    this.buffer.push(entry);
    if (this.buffer.length > this.maxBuffer) {
      this.buffer.shift();
    }

    try {
      fs.appendFileSync(this.logFile, `${JSON.stringify(entry)}\n`, 'utf8');
    } catch {
      // Do not crash service on transient log write failure
    }

    return entry;
  }

  info(component: string, message: string, opts?: { request_id?: string; meta?: Record<string, unknown> }): LogEntry {
    return this.log('info', component, message, opts);
  }

  warn(component: string, message: string, opts?: { request_id?: string; meta?: Record<string, unknown> }): LogEntry {
    return this.log('warn', component, message, opts);
  }

  error(component: string, message: string, opts?: { request_id?: string; meta?: Record<string, unknown> }): LogEntry {
    return this.log('error', component, message, opts);
  }

  listRecent(limit = 100): LogEntry[] {
    return this.buffer.slice(-limit).reverse();
  }
}
