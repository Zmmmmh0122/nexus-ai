# HANDOFF.md — 开发现场与跨会话交接

> 最后更新：2026-12-15 00:09 (+08:00)

## 当前开发版本
- `v0.1.0`

## 当前开发阶段
- **V0.1 — Foundation（已完成并验证）**，下一阶段进入 **V0.2 — Usage Intelligence**。

## 已完成的功能
1. Monorepo 底座与 7 份项目记忆文档 + Antigravity Workspace Rules（`.agents/rules/long-term-development.md`）。
2. `@nexus-ai/contracts`：Zod 契约、事件信封、错误码、8 模块状态矩阵、实现状态与数据可信度分离定义。
3. `@nexus-ai/platform-windows`：Windows 用户数据目录、原子服务发现文件、DPAPI 凭据保护封装。
4. `@nexus-ai/storage`：`node:sqlite` WAL 持久化、版本化迁移、事务发件箱、幂等表、审计日志、在线备份。
5. `@nexus-ai/service`：`127.0.0.1` 认证 HTTP + WebSocket 服务、本地事件总线、脱敏日志、扩展配对与撤销、重启持久化。
6. `@nexus-ai/desktop`：Electron 安全主进程/Preload + React/Tailwind 商业级深/浅双色 UI、中英文切换、八大模块导航、Overview 实时总览（无假数据）、Settings 诊断/配对/备份/日志。
7. `@nexus-ai/extension`（Chrome/Edge Manifest V3）与 `@nexus-ai/native-host`（Native Messaging 桥）。

## 正在执行的任务
- 无（V0.1 阶段已收尾并提交）。

## 尚未完成的任务
- V0.2：Provider Adapter 基础框架（`packages/providers`）与首批平台（OpenAI / Anthropic / Google / DeepSeek / OpenRouter / Cursor）授权数据采集、Token/费用/额度核算及可信度标注。
- V0.3：Agent Registry & Runtime Manager（Claude Code / Codex / Gemini CLI）。
- V0.4：Model Center 与 Prompt Center。
- V0.5：Project Workspaces 与 Automation 引擎。
- V1.0：全模块整合、Windows 安装包与端到端实测。

## 本次修改的文件
- 根目录：`package.json`、`tsconfig.base.json`、`vitest.config.ts`、`.gitignore`、`PROJECT.md`、`ARCHITECTURE.md`、`TASKS.md`、`CHANGELOG.md`、`DECISIONS.md`、`AGENTS.md`、`HANDOFF.md`
- 规则：`.agents/rules/long-term-development.md`
- 共享包：`packages/contracts/*`、`packages/platform-windows/*`、`packages/storage/*`
- 应用：`apps/service/*`、`apps/desktop/*`、`apps/extension/*`、`apps/native-host/*`
- 测试：`tests/v0_1_foundation.test.ts`

## 当前存在的问题
- 当前工作区路径为 `C:\Projects\nexus-ai`，需在 Antigravity 中将该目录设为 Active Workspace，以便新会话自动发现并加载 `.agents/rules/long-term-development.md` 与 `AGENTS.md`。
- Windows 下直连 GitHub 下载 Electron 二进制可能触发 `ECONNRESET`，安装依赖时建议使用 `$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`。
- 本机 PowerShell 执行策略禁止 `.ps1` shim，执行 npm 命令请使用 `npm.cmd` / `npx.cmd`。

## 已尝试的解决方案
- 通过设置 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 解决了 Electron 二进制下载 `ECONNRESET` 问题，`npm.cmd install` 顺利完成。

## 最新测试结果
- `npm.cmd test`：**1 passed (1), 5 passed (5)**（覆盖 A01 空态无假数据、认证/Origin/脱敏边界、设置持久化与重启恢复、幂等冲突、SQLite 在线备份、A06 扩展配对与撤销、A09 WebSocket 实时事件流、Workspace Rules 校验）。
- `npm.cmd run build:renderer --workspace=@nexus-ai/desktop`：**构建成功**（1607 modules，1.73s，0 errors）。

## 当前 Git 状态
- 分支：`main`，V0.1 Foundation 已完成提交（工作树干净）。

## 下一步具体执行计划
1. 启动 V0.2 — Usage Intelligence：创建 `packages/providers/` 与 `ProviderAdapter` 契约。
2. 在 `@nexus-ai/storage` 新增 V2 迁移：`usage_facts`、`charges`、`quota_snapshots`、`price_versions`、`sync_cursors`。
3. 接入首批真实授权数据源（如 OpenAI / Anthropic / Gemini API 或本地 CLI 报告）并实现 A02–A05 自动化验收测试。
4. 在桌面端 `Usage` 模块接入真实数据视图（保留严格可信度标签，无假数据）。

## 必须遵守的用户要求
- UI 保持成熟商业软件的高品质深色优先视觉风格（支持浅色与中英文）。
- 严格遵循 Local-first、安全隐私边界，严禁使用静态假数据冒充真实功能。
- 每次阶段/模块完成后同步维护全部 7 份项目记忆文档并运行自动化测试与 Git Commit。
