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

## 核心子系统（V0.1–V0.5）

- **Provider Adapter System (`packages/providers`)**：支持免 API Key 自动读取本机 `.codex`（ChatGPT/Codex 调用与 Plus/Pro 5h/周订阅额度）、`.gemini`（Antigravity & Gemini CLI）、`.claude`（Claude Code JSONL），按模型实际所属厂商（OpenAI / Google / Anthropic / DeepSeek）精确归类，同时兼容 OpenRouter/API 端点探测与 JSON/CSV 导入。
- **Agent Runtime Manager (`packages/agent-runtime`)**：本机 CLI 自动发现、通过 `stdin` 标准输入安全注入提示词与上游产物/工作空间上下文清单、SHA-256 操作摘要审批失效边界（A07）、崩溃重启 `reconciling` 核查（A08）与 Windows `taskkill /T /F` 进程树终止。
- **Workspace Context Hub (`packages/storage` V7)**：受控路径校验、排除 `.env*`/私钥敏感文件、只读索引核心工程记忆文档、`wx` 排他锁安全补齐缺失模板、无损解除关联（绝不删除用户磁盘文件 A12），以及带 Agent 授权白名单的版本化 `ContextManifest`。
- **Local Automation Scheduler (`apps/service` + `packages/storage` V7)**：支持定时日报、额度高水位去重预警、Agent 终态归档、Loop Guard 防递归死循环、设备休眠唤醒恢复策略（`run_once` 合并补跑一次 / `skip` 跳过逾期 A11），外部 Agent 派发动作强制进入人工审批。

## 阶段演进

- **V0.1 Foundation（已完成）**：底座、认证通信、SQLite 迁移、事件总线、基础 Dashboard、八模块导航、设置、日志、扩展与 Native Host。
- **V0.2 Usage Intelligence（已完成）**：Provider Adapter 框架、本机免密钥采集、三大公司分栏遥测、Token/成本/额度分析与可信度标记。
- **V0.3 Agent Management（已完成）**：Agent Registry、Runtime Manager、Claude Code / Codex / Gemini CLI 接入、DAG 任务图与审批。
- **V0.4 Intelligence Center（已完成）**：Model Center（含新一代模型自动发现）与 Prompt Center（含扩展快捷插入）。
- **V0.5 Workspace & Automation（已完成）**：项目上下文受控共享、本地自动化规则引擎与通知日报中心。
- **V1.0 Stable Release（下一阶段）**：全模块整合、导入恢复闭环、Windows 安装包打包与用户/开发者文档完善。
