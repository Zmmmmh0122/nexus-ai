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

- [x] `[已实现]` Provider Adapter 基础框架（`@nexus-ai/providers`：Claude Code 本机 JSONL 采集、OpenRouter 真实额度同步、OpenAI/Anthropic/Gemini/DeepSeek 连接探测、官方 JSON/CSV 导入）
- [x] `[已实现]` SQLite V2 迁移（`accounts`、`usage_facts`、`charges`、`quota_snapshots`、`price_versions`）与 Token/费用/额度精确核算引擎
- [x] `[已实现]` 桌面端 `Usage` 完整交互界面（Token 趋势图/模型排行、API 与订阅分离费用账本、5h/周额度监控、DPAPI 加密数据源管理）与 `Overview` 真实图表联动
- [x] `[已实现]` V0.2 自动化验收测试（A02–A05 + Claude Code 适配器，9/9 通过）

## V0.3 — Agent Management

- [x] `[已实现]` Agent Registry & `@nexus-ai/agent-runtime`（本机 Claude Code / OpenAI Codex / Gemini CLI 及自定义 CLI 自动探测、安全标准输入传参与进程树终止）
- [x] `[已实现]` SQLite V3 迁移（`agents`、`tasks`、`task_edges`、`runs`、`run_logs`、`artifacts`、`approvals`）与 DAG 循环校验、显式版本化产物交接协议
- [x] `[已实现]` 操作摘要 SHA-256 审批失效边界（A07）、崩溃重启 `reconciling` 核查（A08）、依赖失败隔离与诚实禁用非安全暂停（A10）
- [x] `[已实现]` 桌面端 `Agents` 完整交互中心（任务编排与三阶段协作流水线、实时终端流与交接产物监控、智能体注册中心）及 `Overview` 真实活跃数联动
- [x] `[已实现]` V0.3 自动化验收测试（13/13 全部通过）

## V0.4 — Intelligence Center

- [x] `[已实现]` Model Center（SQLite V4 `models_catalog` + `task_model_bindings`、8 大主流模型内置参数、自定义模型与单价管理并联动 `Usage` 估算、多模型横向对比、透明场景推荐引擎）
- [x] `[已实现]` Prompt Center（SQLite V4 `prompts` + `prompt_versions` 只追加修订历史、编程/研究/学习/分析/写作五大内置模板、安全变量渲染且临时变量零落库、本地零外发规则优化与模型风格适配）
- [x] `[已实现]` Chrome/Edge 浏览器扩展与 Native Host 升级（配对令牌 DPAPI 保管、仅读取已授权共享模板、变量填充预览并一键插入网页聊天输入框且不自动提交）
- [x] `[已实现]` V0.4 自动化验收测试（15/15 全部通过）

## V0.5 — Workspace & Automation

- [x] `[已实现]` SQLite V7 迁移（`workspaces`、`workspace_documents`、`context_manifests`、`automation_rules`、`automation_runs`、`notifications` 及任务上下文绑定列）
- [x] `[已实现]` Project Workspaces（受控路径校验、敏感文件隔离、核心工程文档只读索引与 `TASKS.md` 进度解析、`wx` 不覆盖安全补齐、无损解除关联 A12、带 Agent 授权白名单的版本化 `ContextManifest` 生成与任务自动注入）
- [x] `[已实现]` Automation & Notification 引擎（每日 AI 使用与费用 Markdown 日报、80% 订阅额度去重预警、Agent 完成/失败自动整理、Loop Guard 防循环、休眠唤醒 `run_once`/`skip` 恢复策略 A11、派发 Agent 任务强制审批门禁）
- [x] `[已实现]` 桌面端 `Workspaces`（4-Tab）与 `Automations`（3-Tab + 通知日报中心 + 侧边栏/顶栏未读角标）交互界面上线，点亮全部 8 大核心模块
- [x] `[已实现]` V0.5 自动化验收测试（覆盖 A11、A12 与多 Agent 上下文授权隔离，累计 19/19 全部通过）

## V1.0 — Stable Release

- [x] `[已实现]` 四类配置导出与合并恢复、V0.5 兼容、已读通知与 30 天前运行日志的二次确认清理
- [x] `[已实现]` 七个非首页模块与浏览器预览桥按需加载，移除旧占位页面，首页 JS 控制在 250 kB 以内
- [x] `[已实现]` 独立服务构建与 Windows x64 便携版、NSIS 安装包、浏览器本地桥
- [x] `[已实现]` 用户和开发者指南、全量回归（6 个文件 28/28）、便携版及 NSIS 提取版的八模块与数据维护验收
- [x] `[已实现]` 原生桥配对、DPAPI、共享模板及撤销的真实管道验收

## 公开发行验证

- [x] [已实现] Windows 11 x64 安装向导、同版覆盖和卸载，清单比对、保留额外文件、便携版回归。
- [x] [已实现] Chrome / Edge 159 实际注册和受控页面交互，覆盖配对、插入、额度确认与撤销。
- [x] [已实现] 29 项自动化测试、MIT 许可、中英文首页、使用说明、贡献与安全报告指南。
- [ ] [尚未实现] Windows 10 x64 实机验证、跨版本安装升级及真实厂商页面复测。
- [ ] [尚未实现] 可信代码签名。
