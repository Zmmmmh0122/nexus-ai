# AGENTS.md — AI 编程智能体协作规范

所有参与 `nexus-ai`（智枢）开发的 AI 编程智能体（包括 Claude Code、Codex、Gemini CLI 及 Antigravity）必须共同遵守以下开发规范。

## 1. 架构与边界红线

1. **单一写入口**：只有 `apps/service` 允许写入 SQLite 数据库。`apps/desktop`（Electron）与 `apps/extension`（浏览器扩展）必须通过认证后的本地 API / IPC / Native Messaging 访问数据。
2. **禁止假数据冒充真实功能**：严禁在界面或接口中硬编码静态模拟 Token、费用、额度或运行记录来伪装已实现功能。所有未接入数据源的指标必须返回 `unknown` 或空态，并明确标明状态：
   - 实现状态：`implemented`（已实现）、`partial`（部分实现）、`not_implemented`（尚未实现）、`awaiting_provider`（等待平台接口支持）
   - 数据可信度：`reported`（官方/工具实测）、`observed`（页面可见观测）、`manual`（用户手动登记）、`estimated`（估算）、`unknown`（未知）
3. **本地安全与隐私**：
   - 本地服务默认仅绑定 `127.0.0.1`，所有业务接口强制校验认证凭据、Host 与 Origin。
   - Electron 渲染进程必须保持 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`，严禁暴露通用 IPC 或任意文件/命令执行通道。
   - API Key 与客户端凭据严禁明文写入业务数据库或日志；日志必须经过敏感字段脱敏。
   - 浏览器扩展严禁默认申请全站权限，严禁读取 Cookie、密码或隐藏凭据。
4. **分阶段交付**：严格按 V0.1 → V0.2 → V0.3 → V0.4 → V0.5 → V1.0 推进，每个阶段必须交付可运行、可测试的成果。

## 2. 开发流程要求

1. 先核对 `PROJECT.md`、`ARCHITECTURE.md` 与 `DECISIONS.md`，确保不破坏既有边界。
2. 先建立/更新 `@nexus-ai/contracts` 契约与 `@nexus-ai/storage` 数据模型，再实现服务接口，最后接入 UI。
3. 每完成一个模块必须运行 `npm.cmd test` 验证通过，不得提交未经验证的大块代码。
4. 发现问题优先修复，不得将未完成的功能在 `TASKS.md` 中标记为 `[已实现]`。
5. 每次开发结束或完成独立任务/测试阶段时，必须同步更新项目记忆文件（已有文件必须保留，禁止未经检查直接覆盖）：
   - `PROJECT.md`（若项目范围或启动方式变化）
   - `ARCHITECTURE.md`（若模块或通信契约变化）
   - `TASKS.md`（更新各任务完成状态）
   - `CHANGELOG.md`（记录本次真实交付内容）
   - `DECISIONS.md`（记录重要技术选型与权衡）
   - `HANDOFF.md`（更新最新开发现场与跨会话交接信息）
6. 新会话启动时，按 `AGENTS.md` → `HANDOFF.md` → `TASKS.md` → `PROJECT.md` → `ARCHITECTURE.md` → `DECISIONS.md` → `CHANGELOG.md` 顺序恢复现场，并核对实际代码、Git 状态与测试结果。
7. 每完成一个阶段并通过验收测试后，执行规范的 Git Commit。

## 3. Windows 环境说明

- 本项目目标平台为 Windows 10/11，使用 Node.js 24+ 内置 `node:sqlite`。
- 若 PowerShell 执行策略限制 `.ps1` 脚本，请使用 `npm.cmd` / `npx.cmd` 执行命令。
