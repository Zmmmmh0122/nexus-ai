import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import type {
  AgentCapabilities,
  AgentDriverType,
  AgentRecord,
  AgentStatus,
  EventEnvelope,
  RunRecord,
} from '@nexus-ai/contracts';
import type { NexusStorage } from '@nexus-ai/storage';

export interface BuiltinCliPreset {
  id: string;
  name: string;
  driverType: AgentDriverType;
  executable: string;
  argsTemplate: string[];
}

export const BUILTIN_CLI_PRESETS: BuiltinCliPreset[] = [
  {
    id: 'agt_claude_code',
    name: 'Claude Code',
    driverType: 'claude-code',
    executable: 'claude',
    argsTemplate: ['-p'],
  },
  {
    id: 'agt_openai_codex',
    name: 'OpenAI Codex CLI',
    driverType: 'codex',
    executable: 'codex',
    argsTemplate: ['exec', '-'],
  },
  {
    id: 'agt_gemini_cli',
    name: 'Gemini CLI',
    driverType: 'gemini-cli',
    executable: 'gemini',
    argsTemplate: [],
  },
];

export function resolveExecutablePath(executable: string): string | null {
  const trimmed = executable.trim();
  if (!trimmed) return null;

  if (path.isAbsolute(trimmed) || trimmed.includes(path.sep) || trimmed.includes('/')) {
    return fs.existsSync(trimmed) ? path.resolve(trimmed) : null;
  }

  try {
    const locator = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(locator, [trimmed], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return null;
    // Prefer .cmd or .exe over extensionless bash shims on Windows
    if (process.platform === 'win32') {
      const exeOrCmd = lines.find((l) => /\.(exe|cmd|bat)$/i.test(l));
      return exeOrCmd ?? lines[0]!;
    }
    return lines[0]!;
  } catch {
    return null;
  }
}

function spawnCrossPlatform(
  resolvedBinary: string,
  args: string[],
  options: { cwd: string },
): ChildProcess {
  const isWinBatch = process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolvedBinary);
  if (isWinBatch) {
    // Safely wrap .cmd/.bat invocation without passing untrusted prompt data in args
    const quotedBin = `"${resolvedBinary.replace(/"/g, '')}"`;
    const quotedArgs = args.map((a) => `"${a.replace(/"/g, '\\"')}"`).join(' ');
    const commandLine = quotedArgs ? `${quotedBin} ${quotedArgs}` : quotedBin;
    return spawn('cmd.exe', ['/d', '/s', '/c', `"${commandLine}"`], {
      cwd: options.cwd,
      windowsHide: true,
      windowsVerbatimArguments: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }

  return spawn(resolvedBinary, args, {
    cwd: options.cwd,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

export function probeAgentExecutable(executable: string): {
  resolvedPath: string | null;
  version: string | null;
  status: AgentStatus;
  capabilities: AgentCapabilities;
  error: string | null;
} {
  const resolved = resolveExecutablePath(executable);
  if (!resolved) {
    return {
      resolvedPath: null,
      version: null,
      status: 'missing_binary',
      capabilities: {
        can_execute: false,
        can_cancel: false,
        can_pause: false,
        supports_stdin_prompt: true,
      },
      error: `本机 PATH 中未找到可执行文件：${executable}`,
    };
  }

  let version: string | null = null;
  try {
    const isWinBatch = process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolved);
    const out = isWinBatch
      ? execFileSync('cmd.exe', ['/d', '/s', '/c', `"${resolved}" --version`], {
          encoding: 'utf8',
          timeout: 5000,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      : execFileSync(resolved, ['--version'], {
          encoding: 'utf8',
          timeout: 5000,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
    version = out.trim().split(/\r?\n/)[0]?.slice(0, 80) || 'detected';
  } catch {
    version = 'detected';
  }

  return {
    resolvedPath: resolved,
    version,
    status: 'ready',
    capabilities: {
      can_execute: true,
      can_cancel: true,
      // Standard non-ACP CLI processes do not support protocol-safe pause/resume (A10)
      can_pause: false,
      supports_stdin_prompt: true,
    },
    error: null,
  };
}

export class AgentRuntimeManager {
  private readonly activeProcesses = new Map<string, { child: ChildProcess; cancelled: boolean }>();
  private shuttingDown = false;

  constructor(
    private readonly storage: NexusStorage,
    private readonly emitEvent: (event: EventEnvelope) => void,
  ) {}

  public discoverBuiltinAgents(defaultWorkingDir?: string): AgentRecord[] {
    const cwd = defaultWorkingDir ?? os.homedir();
    const discovered: AgentRecord[] = [];
    const now = new Date().toISOString();

    for (const preset of BUILTIN_CLI_PRESETS) {
      const existing = this.storage.getAgent(preset.id);
      const probe = probeAgentExecutable(existing?.executable ?? preset.executable);
      const { agent, event } = this.storage.upsertAgent({
        id: preset.id,
        name: existing?.name ?? preset.name,
        driverType: preset.driverType,
        executable: existing?.executable ?? preset.executable,
        resolvedPath: probe.resolvedPath,
        argsTemplate: existing?.args_template ?? preset.argsTemplate,
        version: probe.version,
        workingDir: existing?.working_dir ?? cwd,
        status: probe.status,
        capabilities: probe.capabilities,
        requireApproval: existing?.require_approval ?? true,
        lastProbedAt: now,
        lastError: probe.error,
      });
      this.emitEvent(event);
      discovered.push(agent);
    }

    return discovered;
  }

  public startTaskExecution(taskId: string): RunRecord {
    const task = this.storage.getTask(taskId);
    if (!task) {
      const err = new Error('TASK_NOT_FOUND');
      (err as Error & { code?: string }).code = 'NOT_FOUND';
      throw err;
    }

    const agent = this.storage.getAgent(task.agent_id);
    if (!agent) {
      const err = new Error('AGENT_NOT_FOUND');
      (err as Error & { code?: string }).code = 'NOT_FOUND';
      throw err;
    }

    const binary = agent.resolved_path ?? resolveExecutablePath(agent.executable);
    if (!binary || !agent.capabilities.can_execute) {
      const err = new Error(`Agent "${agent.name}" 可执行文件未就绪：${agent.executable}`);
      (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
      throw err;
    }

    const { run, events } = this.storage.createRunForTask(task.id);
    for (const ev of events) this.emitEvent(ev);

    const cwd = fs.existsSync(task.working_dir) ? task.working_dir : os.homedir();
    const composedPrompt = run.handoff_context
      ? `${task.goal}\n\n=== 上游协作任务交接产物 (Explicit Task Handoff) ===\n${run.handoff_context}\n`
      : task.goal;

    const child = spawnCrossPlatform(binary, agent.args_template, { cwd });
    this.activeProcesses.set(run.id, { child, cancelled: false });
    this.storage.markRunRunning(run.id, child.pid ?? null);

    const sysChunk = this.storage.appendRunLog(
      run.id,
      'system',
      `[Nexus Runtime] Launched ${agent.name} (${binary}) in ${cwd} [PID: ${child.pid ?? 'unknown'}]`,
    );
    this.emitEvent(
      this.storage.appendEvent({
        type: 'run.log_appended',
        subject: { type: 'run', id: run.id },
        payload: { offset: sysChunk.offset, stream: 'system' },
      }),
    );

    // Send prompt over stdin so untrusted text is never interpolated into shell arguments
    if (child.stdin) {
      child.stdin.on('error', () => {
        // ignore broken pipe if child exits early without reading stdin
      });
      child.stdin.write(composedPrompt, 'utf8');
      child.stdin.end();
    }

    let stdoutAcc = '';
    let stderrAcc = '';

    child.stdout?.on('data', (buf: Buffer) => {
      if (this.shuttingDown) return;
      const text = buf.toString('utf8');
      stdoutAcc += text;
      const chunk = this.storage.appendRunLog(run.id, 'stdout', text);
      this.emitEvent(
        this.storage.appendEvent({
          type: 'run.log_appended',
          subject: { type: 'run', id: run.id },
          payload: { offset: chunk.offset, stream: 'stdout' },
        }),
      );
    });

    child.stderr?.on('data', (buf: Buffer) => {
      if (this.shuttingDown) return;
      const text = buf.toString('utf8');
      stderrAcc += text;
      const chunk = this.storage.appendRunLog(run.id, 'stderr', text);
      this.emitEvent(
        this.storage.appendEvent({
          type: 'run.log_appended',
          subject: { type: 'run', id: run.id },
          payload: { offset: chunk.offset, stream: 'stderr' },
        }),
      );
    });

    child.on('error', (err) => {
      this.activeProcesses.delete(run.id);
      if (this.shuttingDown) return;
      this.storage.appendRunLog(run.id, 'system', `[Nexus Runtime Error] ${err.message}`);
      const done = this.storage.completeRun(run.id, {
        status: 'failed',
        exitCode: null,
        errorMessage: err.message,
      });
      for (const ev of done.events) this.emitEvent(ev);
    });

    child.on('close', (code) => {
      const state = this.activeProcesses.get(run.id);
      this.activeProcesses.delete(run.id);
      if (this.shuttingDown) return;

      const wasCancelled = state?.cancelled ?? false;
      const status = wasCancelled ? 'cancelled' : code === 0 ? 'succeeded' : 'failed';
      const errorMessage =
        status === 'failed' ? (stderrAcc.trim().slice(-400) || `进程退出码 ${code ?? 'unknown'}`) : null;

      this.storage.appendRunLog(
        run.id,
        'system',
        `[Nexus Runtime] Process exited with code ${code ?? 'null'} -> ${status}`,
      );

      const done = this.storage.completeRun(run.id, {
        status,
        exitCode: code,
        errorMessage,
        outputText: stdoutAcc.trim() || '(无标准输出)',
      });
      for (const ev of done.events) this.emitEvent(ev);

      // Automatically dispatch any downstream DAG tasks that are now unlocked and do not need interactive approval!
      for (const unlockedTaskId of done.unlockedTaskIds) {
        try {
          this.startTaskExecution(unlockedTaskId);
        } catch {
          // If blocked by missing binary or approval, task stays in its persisted state
        }
      }
    });

    return this.storage.getRun(run.id)!;
  }

  public cancelRun(runId: string): boolean {
    const active = this.activeProcesses.get(runId);
    if (!active) {
      const persisted = this.storage.getRun(runId);
      if (persisted && (persisted.status === 'queued' || persisted.status === 'awaiting_approval')) {
        const done = this.storage.completeRun(runId, { status: 'cancelled', exitCode: null });
        for (const ev of done.events) this.emitEvent(ev);
        return true;
      }
      return false;
    }

    active.cancelled = true;
    const pid = active.child.pid;
    if (pid) {
      if (process.platform === 'win32') {
        try {
          execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          });
        } catch {
          active.child.kill();
        }
      } else {
        active.child.kill('SIGTERM');
      }
    } else {
      active.child.kill();
    }
    return true;
  }

  public pauseRun(runId: string): never {
    const run = this.storage.getRun(runId);
    const agent = run ? this.storage.getAgent(run.agent_id) : null;
    const err = new Error(
      `智能体「${agent?.name ?? 'CLI'}」当前通过标准 CLI 进程接入，不支持协议级安全暂停（can_pause=false），禁止伪造暂停状态。`,
    );
    (err as Error & { code?: string }).code = 'VALIDATION_ERROR';
    throw err;
  }

  public async shutdownAll(): Promise<void> {
    this.shuttingDown = true;
    const exits: Array<Promise<void>> = [];
    for (const [runId, entry] of this.activeProcesses) {
      exits.push(
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1500);
          entry.child.once('close', () => {
            clearTimeout(timer);
            resolve();
          });
        }),
      );
      this.cancelRun(runId);
    }
    await Promise.all(exits);
  }
}
