import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NexusService } from '../apps/service/src/server.js';

const tempDirs: string[] = [];

function createTempDir(prefix = 'nexus-ai-v05-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Nexus AI V0.5 Workspaces & Automations (A11 & A12)', () => {
  it('A12: indexes workspace read-only, excludes secrets, never overwrites existing files, and preserves disk files on unlink', async () => {
    const dataDir = createTempDir('nexus-data-');
    const projectDir = createTempDir('user-project-');

    const originalProjectMd = '# My Precious Project\nDO_NOT_OVERWRITE_USER_CONTENT';
    fs.writeFileSync(path.join(projectDir, 'PROJECT.md'), originalProjectMd, 'utf8');
    fs.writeFileSync(
      path.join(projectDir, 'TASKS.md'),
      '# Tasks\n- [x] Done item 1\n- [x] Done item 2\n- [ ] Pending item 3\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ name: 'demo', dependencies: { react: '^19.0.0' }, devDependencies: { typescript: '^5.8.0' } }),
      'utf8',
    );
    // Sensitive files that must never appear in workspace top_files
    fs.writeFileSync(path.join(projectDir, '.env'), 'OPENAI_API_KEY=sk-top-secret-123', 'utf8');
    fs.writeFileSync(path.join(projectDir, 'prod.key'), 'PRIVATE_KEY_MATERIAL', 'utf8');

    const service = new NexusService({ dataDir, port: 0 });
    const { port, desktopToken } = await service.start();
    const headers = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      const createRes = await fetch(`http://127.0.0.1:${port}/v1/workspaces`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'User Project Alpha',
          root_path: projectDir,
          scaffold_missing_docs: true,
        }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as {
        workspace: {
          id: string;
          tech_stack: string[];
          progress: { completed_items: number; pending_items: number; percent: number };
        };
        scaffolded_docs: string[];
      };

      // Existing PROJECT.md & TASKS.md were skipped; missing ARCHITECTURE/CHANGELOG/DECISIONS were safely created
      expect(fs.readFileSync(path.join(projectDir, 'PROJECT.md'), 'utf8')).toBe(originalProjectMd);
      expect(created.scaffolded_docs).toContain('ARCHITECTURE.md');
      expect(created.scaffolded_docs).not.toContain('PROJECT.md');
      expect(created.workspace.tech_stack).toEqual(expect.arrayContaining(['Node.js', 'TypeScript', 'React']));
      expect(created.workspace.progress).toEqual({
        completed_items: 2,
        pending_items: 1,
        percent: 66.7,
      });

      const detailRes = await fetch(`http://127.0.0.1:${port}/v1/workspaces/${created.workspace.id}`, { headers });
      expect(detailRes.status).toBe(200);
      const detail = (await detailRes.json()) as {
        top_files: Array<{ name: string }>;
        documents: Array<{ doc_name: string; exists_on_disk: boolean; content: string | null }>;
      };

      const fileNames = detail.top_files.map((f) => f.name);
      expect(fileNames).toContain('PROJECT.md');
      expect(fileNames).not.toContain('.env');
      expect(fileNames).not.toContain('prod.key');

      // Unlink workspace -> MUST NOT delete any user files on disk!
      const delRes = await fetch(`http://127.0.0.1:${port}/v1/workspaces/${created.workspace.id}`, {
        method: 'DELETE',
        headers,
      });
      expect(delRes.status).toBe(200);
      const delBody = (await delRes.json()) as { unlinked: boolean; disk_files_deleted: boolean };
      expect(delBody.unlinked).toBe(true);
      expect(delBody.disk_files_deleted).toBe(false);

      // Every single user file remains intact byte-for-byte
      expect(fs.readFileSync(path.join(projectDir, 'PROJECT.md'), 'utf8')).toBe(originalProjectMd);
      expect(fs.existsSync(path.join(projectDir, 'TASKS.md'))).toBe(true);
      expect(fs.existsSync(path.join(projectDir, '.env'))).toBe(true);
    } finally {
      await service.stop();
    }
  });

  it('enforces agent authorization when injecting versioned Workspace Context Manifests into Agent tasks', async () => {
    const dataDir = createTempDir('nexus-ctx-data-');
    const projectDir = createTempDir('nexus-ctx-proj-');
    fs.writeFileSync(path.join(projectDir, 'PROJECT.md'), '# Shared Secret Architecture Spec ALPHA-777', 'utf8');

    const dumpStdinScript = path.join(dataDir, 'dump-stdin.mjs');
    fs.writeFileSync(
      dumpStdinScript,
      `let buf = ''; process.stdin.on('data', c => buf += c); process.stdin.on('end', () => { console.log(buf.includes('ALPHA-777') ? 'HAS_CONTEXT' : 'NO_CONTEXT'); });`,
      'utf8',
    );

    const service = new NexusService({ dataDir, port: 0 });
    const { port, desktopToken } = await service.start();
    const headers = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      const allowedAg = (await (
        await fetch(`http://127.0.0.1:${port}/v1/agents`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Authorized Agent',
            driver_type: 'custom-cli',
            executable: process.execPath,
            args_template: [dumpStdinScript],
            working_dir: projectDir,
            require_approval: false,
          }),
        })
      ).json()) as { id: string };

      const deniedAg = (await (
        await fetch(`http://127.0.0.1:${port}/v1/agents`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Restricted Agent',
            driver_type: 'custom-cli',
            executable: process.execPath,
            args_template: [dumpStdinScript],
            working_dir: projectDir,
            require_approval: false,
          }),
        })
      ).json()) as { id: string };

      const ws = (await (
        await fetch(`http://127.0.0.1:${port}/v1/workspaces`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: 'Alpha Repo', root_path: projectDir }),
        })
      ).json()) as { workspace: { id: string } };

      const manifest = (await (
        await fetch(`http://127.0.0.1:${port}/v1/workspaces/${ws.workspace.id}/manifests`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            included_docs: ['PROJECT.md'],
            authorized_agents: [allowedAg.id],
          }),
        })
      ).json()) as { id: string; version: number };
      expect(manifest.version).toBe(1);

      // Task for authorized agent includes context manifest
      const tAllowed = (await (
        await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: 'Allowed Task',
            goal: 'Check context',
            agent_id: allowedAg.id,
            workspace_id: ws.workspace.id,
            context_manifest_id: manifest.id,
            require_approval: false,
          }),
        })
      ).json()) as { task: { id: string } };

      // Task for restricted agent omits unauthorized context manifest
      const tDenied = (await (
        await fetch(`http://127.0.0.1:${port}/v1/tasks`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title: 'Denied Task',
            goal: 'Check context',
            agent_id: deniedAg.id,
            workspace_id: ws.workspace.id,
            context_manifest_id: manifest.id,
            require_approval: false,
          }),
        })
      ).json()) as { task: { id: string } };

      await fetch(`http://127.0.0.1:${port}/v1/tasks/${tAllowed.task.id}/start`, { method: 'POST', headers });
      await fetch(`http://127.0.0.1:${port}/v1/tasks/${tDenied.task.id}/start`, { method: 'POST', headers });

      // Wait for completion
      for (let i = 0; i < 40; i++) {
        const arts1 = (await (
          await fetch(`http://127.0.0.1:${port}/v1/artifacts?taskId=${tAllowed.task.id}`, { headers })
        ).json()) as { items: Array<{ content: string }> };
        const arts2 = (await (
          await fetch(`http://127.0.0.1:${port}/v1/artifacts?taskId=${tDenied.task.id}`, { headers })
        ).json()) as { items: Array<{ content: string }> };

        if (arts1.items.length > 0 && arts2.items.length > 0) {
          expect(arts1.items[0]!.content).toContain('HAS_CONTEXT');
          expect(arts2.items[0]!.content).toContain('NO_CONTEXT');
          break;
        }
        await new Promise((r) => setTimeout(r, 60));
      }
    } finally {
      await service.stop();
    }
  });

  it('A11: deduplicates quota threshold alerts, consolidates sleep catch-up schedules, and gates automated agent dispatch behind approval', async () => {
    const dataDir = createTempDir('nexus-auto-');
    const service = new NexusService({ dataDir, port: 0 });
    const { port, desktopToken } = await service.start();
    const headers = { Authorization: `Bearer ${desktopToken}`, 'Content-Type': 'application/json' };

    try {
      // 1. Post an 88% quota snapshot -> built-in rul_quota_80_alert fires once
      const qPayload = {
        account_id: 'acct_plus_1',
        provider: 'openai',
        quota_scope: 'ChatGPT Plus',
        window_id: 'weekly',
        window_type: 'fixed',
        unit: '%',
        percent_used: 88,
        reset_at: '2026-12-20T00:00:00.000Z',
        measurement: 'reported',
        source_label: 'Codex Local',
      };

      const q1 = await fetch(`http://127.0.0.1:${port}/v1/quotas`, {
        method: 'POST',
        headers,
        body: JSON.stringify(qPayload),
      });
      expect(q1.status).toBe(201);

      // Post another breach in the exact same reset window (90%) -> dedup / cooldown prevents spam!
      await fetch(`http://127.0.0.1:${port}/v1/quotas`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...qPayload, percent_used: 90 }),
      });

      const notifs1 = (await (await fetch(`http://127.0.0.1:${port}/v1/notifications`, { headers })).json()) as {
        items: Array<{ category: string; title: string }>;
        unread_count: number;
      };
      const quotaAlerts = notifs1.items.filter((n) => n.category === 'quota');
      expect(quotaAlerts.length).toBe(1);

      // 2. Simulate 72-hour laptop sleep catch-up on daily usage report rule (run_once policy)
      const futureWake = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
      const evalRes = await fetch(`http://127.0.0.1:${port}/v1/automations/evaluate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ now_iso: futureWake }),
      });
      expect(evalRes.status).toBe(200);
      const evalBody = (await evalRes.json()) as {
        runs: Array<{ rule_id: string; trigger_source: string; status: string; report_markdown: string | null }>;
      };
      const dailyCatchUps = evalBody.runs.filter((r) => r.rule_id === 'rul_daily_usage_report');
      expect(dailyCatchUps.length).toBe(1);
      expect(dailyCatchUps[0]!.trigger_source).toBe('catch_up');
      expect(dailyCatchUps[0]!.status).toBe('succeeded');
      expect(dailyCatchUps[0]!.report_markdown).toContain('Nexus AI（智枢）统一使用报告');

      // 3. Automated agent task dispatch MUST enter awaiting_approval, never auto-execute
      await fetch(`http://127.0.0.1:${port}/v1/agents/discover`, { method: 'POST', headers });
      const agRes = (await (await fetch(`http://127.0.0.1:${port}/v1/agents`, { headers })).json()) as {
        items: Array<{ id: string }>;
      };

      const dispatchRule = (await (
        await fetch(`http://127.0.0.1:${port}/v1/automations/rules`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: 'Scheduled Repo Audit',
            trigger_kind: 'schedule_daily',
            trigger_config: { daily_time: '09:00' },
            action_kind: 'dispatch_agent_task',
            action_config: { agent_id: agRes.items[0]!.id, goal: 'Audit repo dependencies' },
          }),
        })
      ).json()) as { id: string; require_approval: boolean };
      expect(dispatchRule.require_approval).toBe(true);

      const runDispatch = (await (
        await fetch(`http://127.0.0.1:${port}/v1/automations/rules/${dispatchRule.id}/run`, {
          method: 'POST',
          headers,
        })
      ).json()) as { run: { status: string; related_task_id: string | null } };
      expect(runDispatch.run.status).toBe('awaiting_approval');
      expect(runDispatch.run.related_task_id).toBeTruthy();

      const approvals = (await (await fetch(`http://127.0.0.1:${port}/v1/approvals`, { headers })).json()) as {
        items: Array<{ task_id: string; status: string }>;
      };
      expect(approvals.items.some((a) => a.task_id === runDispatch.run.related_task_id && a.status === 'pending')).toBe(
        true,
      );
    } finally {
      await service.stop();
    }
  });
});
