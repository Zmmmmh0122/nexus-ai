# Changelog

所有值得注意的变更均记录在此文件中。仅记录已真实交付并验证的功能。

## [0.1.0] - 2026-12-15

### Fixed
- 修复 Windows 下 Electron 主进程直接 spawn `tsx.cmd` 导致的 `Error: spawn EINVAL`（改用 `node.exe` 直接执行 `tsx/dist/cli.mjs`）。
- 修复桌面端多次重启时 `cli_desktop_primary` 引导令牌未随新会话轮换的问题（新增 `rotateClientToken`）。

### Added
- 初始化 `nexus-ai` Monorepo 架构与完整项目记忆文档（`PROJECT.md`、`ARCHITECTURE.md`、`TASKS.md`、`CHANGELOG.md`、`DECISIONS.md`、`AGENTS.md`、`HANDOFF.md`）。
- 配置 Antigravity Workspace Rules（`.agents/rules/long-term-development.md`，`trigger: always_on`）。
- 实现 `@nexus-ai/contracts`：统一 Zod Schema、错误码、事件信封、`UsageFact` 契约及实现状态/数据可信度分离枚举。
- 实现 `@nexus-ai/platform-windows`：`%LOCALAPPDATA%\NexusAI` 目录管理、原子服务发现文件及 Windows DPAPI CurrentUser 凭据保护。
- 实现 `@nexus-ai/storage`：基于 Node 24 内置 `node:sqlite` 的 WAL 数据库、版本化 SQL 迁移、事务发件箱、幂等键存储、配对与客户端仓储及 SQLite Online Backup。
- 实现 `@nexus-ai/service`：仅绑定 `127.0.0.1` 的认证 HTTP + WebSocket 本地服务、本地事件总线、脱敏诊断日志与扩展配对/撤销流程。
- 实现 `@nexus-ai/desktop`：Electron 安全主进程/Preload + React 19 + Tailwind CSS v4 桌面界面（深空曜石/晴空浅色双主题、中英文切换、八大模块导航、Overview 实时总览、Settings 诊断/配对/在线备份/脱敏日志查看）。
- 实现 `@nexus-ai/extension`（Manifest V3）与 `@nexus-ai/native-host`（Native Messaging 通信桥）。
- 新增 V0.1 自动化测试套件 `tests/v0_1_foundation.test.ts`（5/5 通过）并验证前端生产构建通过。
