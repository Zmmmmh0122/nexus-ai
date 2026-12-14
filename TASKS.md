# Nexus AI 开发任务清单 (TASKS.md)

> 状态标记规范：`[已实现]` · `[部分实现]` · `[尚未实现]` · `[等待平台接口支持]`

## V0.1 — Foundation

- [x] `[已实现]` 初始化 Monorepo 结构、Git 仓库与 7 份项目记忆文档 + Antigravity Workspace Rules
- [x] `[已实现]` 共享契约包 `@nexus-ai/contracts`（Zod Schema、错误码、事件信封、模块状态矩阵）
- [x] `[已实现]` SQLite 持久化层 `@nexus-ai/storage`（`node:sqlite` WAL、版本化迁移、仓储、事务发件箱、在线备份）
- [x] `[已实现]` Windows 平台适配 `@nexus-ai/platform-windows`（用户数据目录、DPAPI 凭据保护、原子发现文件）
- [x] `[已实现]` 本地后台服务 `@nexus-ai/service`（127.0.0.1 HTTP + WebSocket、Bearer 认证、Host/Origin 校验、幂等键、配对与撤销、脱敏日志）
- [x] `[已实现]` Electron 桌面应用 `@nexus-ai/desktop`（安全 IPC、深浅双色 Design System、中英文切换、八模块导航、Overview 实时总览、Settings 诊断/配对/备份/日志）
- [x] `[已实现]` Chrome/Edge Manifest V3 扩展 `@nexus-ai/extension` 与 Native Messaging Host `@nexus-ai/native-host`
- [x] `[已实现]` V0.1 自动化测试与重启持久化验证（5/5 通过）及前端生产构建验证

## V0.2 — Usage Intelligence

- [ ] `[尚未实现]` Provider Adapter 基础框架（`packages/providers`）
- [ ] `[尚未实现]` 首批平台授权数据采集、Token/成本/额度核算与可信度标注（通过 A02–A05）

## V0.3 — Agent Management

- [ ] `[尚未实现]` Agent Registry & Runtime Manager
- [ ] `[尚未实现]` Claude Code / OpenAI Codex / Gemini CLI 驱动与多 Agent 任务协作

## V0.4 — Intelligence Center

- [ ] `[尚未实现]` Model Center 与 Prompt Center

## V0.5 — Workspace & Automation

- [ ] `[尚未实现]` Project Workspaces 与 Automation 引擎

## V1.0 — Stable Release

- [ ] `[尚未实现]` 全模块整合、权限体系完善、Windows 安装包与端到端实测
