import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NexusService } from '../apps/service/src/server.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ai-v03-'));
  tempDirs.push(dir);
  return dir;
}

async function waitForTaskTerminal(
  port: number,
  token: string,
  taskId: string,
  expectedStatuses: string[] = ['succeeded', 'failed', 'cancelled'],
  timeoutMs = 8000,
): Promise<{ id: string; status: string; blocked_reason: string | null; latest_run_id: string | null }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { items } = (await res.json()) as {
      items: Array<{ id: string; status: string; blocked_reason: string | null; latest_run_id: string | null }>;
    };
    const found = items.find((t) => t.id === taskId);
    if (found && expectedStatuses.includes(found.status)) {
      return found;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for task ${taskId}`);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Nexus AI V0.3 Agent Management (A07, A08, A10 & Multi-Agent DAG)', () => {
  it('A07: invalidates existing approval when task goal or working_dir changes before execution', async () => {
    const dir = createTempDir();
    const scriptPath = path.join(dir, 'echo-agent.mjs');
    fs.writeFileSync(scriptPath, `console.log('DONE');`, 'utf8');

    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();
    const headers = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      const agRes = await fetch(`http://127.0.0.1:${port}/v1/agents`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Echo Node Agent',
          driver_type: 'custom-cli',
          executable: process.execPath,
          args_template: [scriptPath],
          working_dir: dir,
          require_approval: true,
        }),
      });
      expect(agRes.status).toBe(201);
      const agent = (await agRes.json()) as { id: string };

      const tkRes = await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: 'Safe Read Task',
          goal: 'Inspect README only',
          agent_id: agent.id,
          require_approval: true,
        }),
      });
      expect(tkRes.status).toBe(201);
      const { task, approval } = (await tkRes.json()) as {
        task: { id: string; operation_digest: string };
        approval: { id: string };
      };

      // Approve WITHOUT auto_start
      const decRes = await fetch(`http://127.0.0.1:${port}/v1/approvals/${approval.id}/decision`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ decision: 'approve', auto_start: false }),
      });
      expect(decRes.status).toBe(200);

      // Modify the task goal -> must invalidate previous approval and block unapproved start!
      const patchRes = await fetch(`http://127.0.0.1:${port}/v1/tasks/${task.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ goal: 'Modify production config files' }),
      });
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as {
        task: { status: string; operation_digest: string };
        invalidatedApprovals: number;
      };
      expect(patched.invalidatedApprovals).toBe(1);
      expect(patched.task.operation_digest).not.toBe(task.operation_digest);
      expect(patched.task.status).toBe('awaiting_approval');

      // Trying to start directly without approving the new digest must be rejected (403)
      const startRes = await fetch(`http://127.0.0.1:${port}/v1/tasks/${task.id}/start`, {
        method: 'POST',
        headers,
      });
      expect(startRes.status).toBe(403);
    } finally {
      await service.stop();
    }
  });

  it('executes real multi-agent DAG collaboration with explicit versioned artifact handoff', async () => {
    const dir = createTempDir();
    const analyzerScript = path.join(dir, 'analyzer.mjs');
    const reviewerScript = path.join(dir, 'reviewer.mjs');

    fs.writeFileSync(
      analyzerScript,
      `let input = ''; process.stdin.on('data', d => input += d); process.stdin.on('end', () => { console.log('REQ_SPEC_V1: AUTH_BOUNDARY_OK'); });`,
      'utf8',
    );
    fs.writeFileSync(
      reviewerScript,
      `let input = ''; process.stdin.on('data', d => input += d); process.stdin.on('end', () => { if (input.includes('REQ_SPEC_V1: AUTH_BOUNDARY_OK')) { console.log('HANDOFF_VERIFIED_SUCCESS'); process.exit(0); } else { console.error('MISSING_HANDOFF'); process.exit(2); } });`,
      'utf8',
    );

    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();
    const headers = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      const a1 = (await (
        await fetch(`http://127.0.0.1:${port}/v1/agents`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Analyzer CLI',
            driver_type: 'custom-cli',
            executable: process.execPath,
            args_template: [analyzerScript],
            working_dir: dir,
            require_approval: false,
          }),
        })
      ).json()) as { id: string };

      const a2 = (await (
        await fetch(`http://127.0.0.1:${port}/v1/agents`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Reviewer CLI',
            driver_type: 'custom-cli',
            executable: process.execPath,
            args_template: [reviewerScript],
            working_dir: dir,
            require_approval: false,
          }),
        })
      ).json()) as { id: string };

      const t1 = (await (
        await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: 'Stage 1 Analysis',
            goal: 'Analyze requirements',
            agent_id: a1.id,
            require_approval: false,
          }),
        })
      ).json()) as { task: { id: string } };

      const t2 = (await (
        await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: 'Stage 2 Review',
            goal: 'Verify upstream design',
            agent_id: a2.id,
            depends_on: [t1.task.id],
            require_approval: false,
          }),
        })
      ).json()) as { task: { id: string; status: string } };

      expect(t2.task.status).toBe('blocked');

      // Start Stage 1 -> should complete, save artifact, and automatically unlock & run Stage 2 with handoff!
      const startRes = await fetch(`http://127.0.0.1:${port}/v1/tasks/${t1.task.id}/start`, {
        method: 'POST',
        headers,
      });
      expect(startRes.status).toBe(202);

      const finalT2 = await waitForTaskTerminal(port, desktopToken, t2.task.id);
      expect(finalT2.status).toBe('succeeded');

      const artRes = await fetch(`http://127.0.0.1:${port}/v1/artifacts?taskId=${t2.task.id}`, { headers });
      const { items: arts } = (await artRes.json()) as { items: Array<{ content: string }> };
      expect(arts[0]?.content).toContain('HANDOFF_VERIFIED_SUCCESS');
    } finally {
      await service.stop();
    }
  });

  it('A10: blocks dependent tasks when upstream fails while independent tasks succeed, and refuses fake pause', async () => {
    const dir = createTempDir();
    const failScript = path.join(dir, 'fail.mjs');
    const okScript = path.join(dir, 'ok.mjs');
    fs.writeFileSync(failScript, `console.error('BOOM'); process.exit(1);`, 'utf8');
    fs.writeFileSync(okScript, `console.log('INDEPENDENT_OK');`, 'utf8');

    const service = new NexusService({ dataDir: dir, port: 0 });
    const { port, desktopToken } = await service.start();
    const headers = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      const failAgent = (await (
        await fetch(`http://127.0.0.1:${port}/v1/agents`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Fail Agent',
            driver_type: 'custom-cli',
            executable: process.execPath,
            args_template: [failScript],
            working_dir: dir,
            require_approval: false,
          }),
        })
      ).json()) as { id: string };

      const okAgent = (await (
        await fetch(`http://127.0.0.1:${port}/v1/agents`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'OK Agent',
            driver_type: 'custom-cli',
            executable: process.execPath,
            args_template: [okScript],
            working_dir: dir,
            require_approval: false,
          }),
        })
      ).json()) as { id: string };

      const tFail = (await (
        await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ title: 'Upstream Fail', goal: 'Fail', agent_id: failAgent.id, require_approval: false }),
        })
      ).json()) as { task: { id: string } };

      const tDependent = (await (
        await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: 'Downstream Dependent',
            goal: 'Should stay blocked',
            agent_id: okAgent.id,
            depends_on: [tFail.task.id],
            require_approval: false,
          }),
        })
      ).json()) as { task: { id: string } };

      const tIndependent = (await (
        await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ title: 'Independent Task', goal: 'Run fine', agent_id: okAgent.id, require_approval: false }),
        })
      ).json()) as { task: { id: string } };

      const startFail = (await (
        await fetch(`http://127.0.0.1:${port}/v1/tasks/${tFail.task.id}/start`, { method: 'POST', headers })
      ).json()) as { run: { id: string } };
      await fetch(`http://127.0.0.1:${port}/v1/tasks/${tIndependent.task.id}/start`, { method: 'POST', headers });

      // Honest pause rejection (422)
      const pauseRes = await fetch(`http://127.0.0.1:${port}/v1/runs/${startFail.run.id}/pause`, {
        method: 'POST',
        headers,
      });
      expect(pauseRes.status).toBe(422);

      const doneFail = await waitForTaskTerminal(port, desktopToken, tFail.task.id);
      const doneIndep = await waitForTaskTerminal(port, desktopToken, tIndependent.task.id);
      const doneDep = await waitForTaskTerminal(port, desktopToken, tDependent.task.id, ['blocked']);

      expect(doneFail.status).toBe('failed');
      expect(doneIndep.status).toBe('succeeded');
      expect(doneDep.status).toBe('blocked');
      expect(doneDep.blocked_reason).toContain('执行失败');
    } finally {
      await service.stop();
    }
  });

  it('A08: transitions unconfirmed in-flight runs to reconciling on service restart without duplicate execution', async () => {
    const dir = createTempDir();
    const fixedToken = 'nx_desktop_a08_token';

    // 1. First service session creates a simulated crashed 'running' row
    const s1 = new NexusService({ dataDir: dir, port: 0, desktopBootstrapToken: fixedToken });
    await s1.start();
    s1.storage.db
      .prepare(
        `INSERT INTO tasks (
          id, revision, title, goal, agent_id, working_dir, priority, status,
          require_approval, blocked_reason, latest_run_id, operation_digest, created_at, updated_at
        ) VALUES ('tsk_crash', 1, 'Crashed Task', 'Goal', 'agt_claude_code', 'C:\\\\', 'normal', 'running', 1, NULL, 'run_crash', 'dig_1', '2026-12-15T00:00:00Z', '2026-12-15T00:00:00Z')`,
      )
      .run();
    s1.storage.db
      .prepare(
        `INSERT INTO runs (
          id, task_id, task_revision, attempt, agent_id, agent_name, status, pid,
          operation_digest, handoff_context, exit_code, error_message, started_at, finished_at, created_at
        ) VALUES ('run_crash', 'tsk_crash', 1, 1, 'agt_claude_code', 'Claude Code', 'running', 99999, 'dig_1', NULL, NULL, NULL, '2026-12-15T00:00:00Z', NULL, '2026-12-15T00:00:00Z')`,
      )
      .run();
    await s1.stop();

    // 2. Restart service -> must transition 'run_crash' to 'reconciling', NOT re-run it
    const s2 = new NexusService({ dataDir: dir, port: 0, desktopBootstrapToken: fixedToken });
    const { port } = await s2.start();
    try {
      const runsRes = await fetch(`http://127.0.0.1:${port}/v1/runs`, {
        headers: { Authorization: `Bearer ${fixedToken}` },
      });
      const { items } = (await runsRes.json()) as { items: Array<{ id: string; status: string }> };
      const crashed = items.find((r) => r.id === 'run_crash');
      expect(crashed?.status).toBe('reconciling');

      const resolveRes = await fetch(`http://127.0.0.1:${port}/v1/runs/run_crash/reconcile`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${fixedToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution: 'cancelled' }),
      });
      expect(resolveRes.status).toBe(200);
    } finally {
      await s2.stop();
    }
  });
});
