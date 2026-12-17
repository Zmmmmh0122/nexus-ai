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
- **最小权限与本地优先**：默认仅绑定 `127.0.0.1`，业务请求校验认证头，设置修改、恢复和清理支持幂等键，敏感日志字段自动脱敏，凭据使用 Windows DPAPI 保护。

## 核心子系统（V0.1–V1.0）

- **Provider Adapter System (`packages/providers`)**：支持免 API Key 自动读取本机 `.codex`（ChatGPT/Codex 调用与 Plus/Pro 5h/周订阅额度）、`.gemini`（Antigravity & Gemini CLI）、`.claude`（Claude Code JSONL），按模型实际所属厂商（OpenAI / Google / Anthropic / DeepSeek）精确归类，同时兼容 OpenRouter/API 端点探测与 JSON/CSV 导入。
- **Agent Runtime Manager (`packages/agent-runtime`)**：本机 CLI 自动发现、通过 `stdin` 标准输入安全注入提示词与上游产物/工作空间上下文清单、SHA-256 操作摘要审批失效边界（A07）、崩溃重启 `reconciling` 核查（A08）与 Windows `taskkill /T /F` 进程树终止。
- **Workspace Context Hub (`packages/storage` V7)**：受控路径校验、排除 `.env*`/私钥敏感文件、只读索引核心工程记忆文档、`wx` 排他锁安全补齐缺失模板、无损解除关联（绝不删除用户磁盘文件 A12），以及带 Agent 授权白名单的版本化 `ContextManifest`。
- **Local Automation Scheduler (`apps/service` + `packages/storage` V7)**：支持定时日报、额度高水位去重预警、Agent 终态归档、Loop Guard 防递归死循环、设备休眠唤醒恢复策略（`run_once` 合并补跑一次 / `skip` 跳过逾期 A11），外部 Agent 派发动作强制进入人工审批。

## V1.0 配置迁移与分发

仅主桌面客户端可经命名 IPC 调用以下操作。服务校验身份、权限和输入，扩展无法通过配对申请管理权限。

| 路由 | 权限 | 数据边界 |
| --- | --- | --- |
| `POST /v1/export` | `settings.read` | 返回 `format_version=1` 的配置快照，仅含元数据、偏好设置、自定义模型、提示词最新内容和自动化配置。排除连接、客户、事件、运行态及历史用量。 |
| `POST /v1/import` | `configuration.import` | 直接提交快照，上限 8 MiB。V0.5.0 文件先提取允许的字段，再校验。拒绝未知的配置字段、疑似凭据和身份冲突。 |
| `POST /v1/cleanup` | `maintenance.cleanup` | 仅接受 `{"confirm":true}`。清理已读通知和严格早于服务当前时间 30 天的 `run_logs`，返回截止时间及两类行数。 |

导入按模型厂商和模型 ID、提示词 ID 或唯一标题、规则 ID 合并。提示词内容变化时追加版本，重放相同内容不增加价格、修订或设置版本。保留私有模板的分享边界。新模板默认私有，新增或变更的派发规则停用并保留审批。服务在同一写事务内完成变更、审计和可选幂等键记录。提交后发布 `configuration.imported` 或 `maintenance.cleaned` 及单项事件，桌面合并短时间内的刷新请求。

`apps/service/build.mjs` 将 workspace、Zod、ws 打成单文件 ESM。安装目录由 `Nexus AI.exe`、`resources/app.asar`、`resources/service.mjs` 和 `resources/browser` 组成。桌面主进程通过 `ELECTRON_RUN_AS_NODE=1` 启动服务并使用仅进程生命周期内的引导令牌。浏览器经 `NexusHost.exe` 转发 stdio 帧到 `host.mjs`，宿主按浏览器与扩展 ID 使用 DPAPI 分开保存令牌，读取服务会话复核授权。撤销导致 401 时删除对应的本机令牌。服务只在审批后首次有效领取时生成凭据，数据库保留哈希和领取状态。

## 阶段演进

- **V0.1 Foundation（已完成）**：底座、认证通信、SQLite 迁移、事件总线、基础 Dashboard、八模块导航、设置、日志、扩展与 Native Host。
- **V0.2 Usage Intelligence（已完成）**：Provider Adapter 框架、本机免密钥采集、三大公司分栏遥测、Token/成本/额度分析与可信度标记。
- **V0.3 Agent Management（已完成）**：Agent Registry、Runtime Manager、Claude Code / Codex / Gemini CLI 接入、DAG 任务图与审批。
- **V0.4 Intelligence Center（已完成）**：Model Center（含新一代模型自动发现）与 Prompt Center（含扩展快捷插入）。
- **V0.5 Workspace & Automation（已完成）**：项目上下文受控共享、本地自动化规则引擎与通知日报中心。
- **V1.0 Stable Release** 已加入跨库配置恢复、受控清理、按需分包、Windows x64 交付件和用户及开发者指南。

## 浏览器观测

`POST /v1/observations` 使用 `BrowserObservationSchema` 校验允许的 HTTPS 网站和 0 至 100 的已用百分比，厂商由网站主机名确定。扩展只提交网站来源和确认过的百分比。服务仍允许可选的 `quota_scope` 标签，观测值标记为 `observed`，不进入实付账单。
