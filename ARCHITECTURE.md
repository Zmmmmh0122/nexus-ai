# Nexus AI（智枢）系统架构

> 设计基线 1.0 · 2026-12-14 · 目标平台 Windows 10/11、Chrome、Edge

## 架构总览

Nexus AI 采用三个可独立失效的运行组件：
1. **Desktop Application (`apps/desktop`)**：Electron 主进程（受限 IPC、发送者校验、服务连接管理）+ React 渲染进程（`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`）。
2. **Browser Extension (`apps/extension`) + Native Host (`apps/native-host`)**：Chrome/Edge Manifest V3 扩展，仅在用户触发与明确授权范围下工作，通过 Native Messaging 桥与本地服务通信。
3. **Local Backend Service (`apps/service`)**：唯一写入 SQLite 数据库的模块化单体，仅监听 `127.0.0.1`，提供认证后的 `/v1/*` HTTP API 与 `/v1/events` WebSocket 实时事件流。

## 核心约束

- **单一写入口**：只有 `apps/service` 写入 SQLite（WAL 模式、外键开启）。
- **事实与可信度分离**：严格区分实现状态（`implemented` / `partial` / `not_implemented` / `awaiting_provider`）与数据可信度（`reported` / `observed` / `manual` / `estimated` / `unknown`），禁止使用假数据冒充真实统计。
- **事务发件箱**：业务状态变更与 `event_log` 在同一 SQLite 事务内提交，支持游标增量回放与断线重同步。
- **最小权限与本地优先**：默认仅绑定 `127.0.0.1`，所有写请求校验认证头与幂等键，敏感日志字段自动脱敏，凭据使用 Windows DPAPI 保护。

## 阶段演进

- **V0.1 Foundation**：底座、认证通信、SQLite 迁移、事件总线、基础 Dashboard、八模块导航、设置、日志、扩展与 Native Host。
- **V0.2 Usage Intelligence**：Provider Adapter 框架、首批平台接入、Token/成本/额度分析与可信度标记。
- **V0.3 Agent Management**：Agent Registry、Runtime Manager、Claude Code / Codex / Gemini CLI 接入、任务图与审批。
- **V0.4 Intelligence Center**：Model Center 与 Prompt Center。
- **V0.5 Workspace & Automation**：项目上下文共享与本地自动化规则引擎。
- **V1.0 Stable Release**：全模块整合、权限体系完善、Windows 安装包与端到端实测。
