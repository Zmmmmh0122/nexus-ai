# HANDOFF.md — 开发现场与跨会话交接

> 最后更新：2026-12-15 11:10 (+08:00)

## 当前开发版本
- `v0.2.0`

## 当前开发阶段
- **V0.2 — Usage Intelligence（已完成并验证）**，下一阶段进入 **V0.3 — Agent Management**。

## 已完成的功能
1. **V0.1 Foundation**：Monorepo、SQLite WAL、本地认证 HTTP + WebSocket 服务、Electron 安全桌面端、Chrome/Edge 扩展、桌面快捷方式、Antigravity Workspace Rules 与 7 份项目记忆文件。
2. **V0.2 Usage Intelligence**：
   - `@nexus-ai/providers`：Claude Code 本机 JSONL 日志采集、OpenRouter 真实 Key 额度同步、OpenAI/Anthropic/Gemini/DeepSeek/兼容端点只读探测、官方 JSON/CSV 去重导入。
   - `@nexus-ai/storage` V2 迁移与精确核算引擎（Token 包含关系、订阅/API/退款与估算分离、多币种独立、多窗口额度速率与过期检测）。
   - 桌面端 `Usage` 完整 4-Tab 交互中心（Token 分析 + SVG 趋势图 + 模型排行、费用账本、额度监控、DPAPI 加密连接管理）及 `Overview` 真实指标/图表联动。

## 正在执行的任务
- 无（V0.2 已完成测试、构建与 Git 提交）。

## 尚未完成的任务
- **V0.3 — Agent Management**：Agent Registry（自动探测本机 Claude Code / Codex / Gemini CLI）、Agent Runtime Manager、任务 DAG、执行监控与人工审批。
- **V0.4 — Intelligence Center**：Model Center 与 Prompt Center（含扩展快捷插入）。
- **V0.5 — Workspace & Automation**：项目工作空间上下文共享与本地自动化规则引擎。
- **V1.0 — Stable Release**：全模块整合与 Windows 安装包。

## 本次修改的文件
- `packages/contracts/src/index.ts`
- `packages/storage/src/index.ts`
- `packages/providers/*`（新增）
- `apps/service/package.json`、`apps/service/src/server.ts`
- `apps/desktop/electron/main.cjs`、`apps/desktop/electron/preload.cjs`
- `apps/desktop/src/lib/api.ts`、`apps/desktop/src/components/UsageView.tsx`（新增）、`OverviewView.tsx`、`Sidebar.tsx`、`RoadmapModuleView.tsx`、`App.tsx`
- `tests/v0_1_foundation.test.ts`、`tests/v0_2_usage_intelligence.test.ts`（新增）
- `TASKS.md`、`CHANGELOG.md`、`HANDOFF.md`

## 当前存在的问题
- 无阻塞性问题。

## 已尝试的解决方案
- 已修复 Windows Electron `spawn EINVAL`（改用 `node.exe` 执行 `tsx/dist/cli.mjs`）及桌面端重启引导令牌轮换。

## 最新测试结果
- `npm.cmd test`：**2 passed (2), 9 passed (9)**（V0.1 5 项 + V0.2 A02–A05 与 Claude Code 适配器 4 项）。
- `npm.cmd run build:renderer --workspace=@nexus-ai/desktop`：**构建成功**（1608 modules，4.31s，0 errors）。

## 当前 Git 状态
- 分支：`main`，V0.2 Usage Intelligence 已完成提交（工作树干净）。

## 下一步具体执行计划
1. 启动 **V0.3 — Agent Management**：设计 `agents`、`tasks`、`task_edges`、`runs`、`tool_calls`、`approvals` V3 数据库迁移。
2. 实现本机 CLI 自动探测（检测 `claude`、`codex`、`gemini` 是否已安装与版本）及受控进程运行时管理器。
3. 上线桌面端 **Agents（智能体中心）** 真实可操作界面（注册/探测 Agent、创建任务与子任务、启动/停止、实时输出日志流、执行前人工审批）。

## 必须遵守的用户要求
- UI 保持成熟商业软件的高品质深色优先视觉风格（支持浅色与中英文）。
- 严格遵循 Local-first、安全隐私边界，严禁使用静态假数据冒充真实功能。
- 每次阶段/模块完成后同步维护全部 7 份项目记忆文档并运行自动化测试与 Git Commit。
