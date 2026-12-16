# Nexus AI（智枢）— ChatGPT / Codex 无缝接力开发完整交接包

> **V1.0 接力更新（2026-12-16）**  第 6 节四项开发任务已经完成，本地版本为 `1.0.0`。当前以 [HANDOFF.md](HANDOFF.md)、[TASKS.md](TASKS.md)、[用户指南](USER_GUIDE.md) 和 [开发指南](DEVELOPER.md) 为准。测试 6 个文件 28/28 通过，首屏 JS 239.84 kB，Windows 便携版和安装包在 `release/`。尚未进行系统安装、浏览器真实注册或签名发布。
>
> 下文为 V0.5 的原始交接记录，保留历史基线、设计要求与第 6 节验收目标。旧提交号、待办、命令和凭据生命周期仅代表交接时状态。


> **生成时间**：2026-12-16 (+08:00)  
> **当前版本**：`v0.5.0`（Git 分支：`main`，最新提交：`db49537`，工作树干净）  
> **项目本地路径**：`C:\Projects\nexus-ai`  
> **本机运行数据目录**：`%LOCALAPPDATA%\NexusAI\`（SQLite 数据库：`%LOCALAPPDATA%\NexusAI\data\nexus.sqlite`，当前 `Schema Version = 7`）  
> **桌面启动快捷方式**：`%USERPROFILE%\Desktop\Nexus AI（智枢）.lnk`

---

## 0. 给 ChatGPT / Codex 的接力指令（可直接作为首轮指令读取）

你正在接手 **Nexus AI（智枢）** 的后续开发。这是一个面向个人用户的 Local-first 跨平台 AI 统一控制中心（Electron 桌面应用 + Chrome/Edge Manifest V3 扩展 + Node.js 本地认证后台服务 + SQLite WAL 数据库）。

目前 **V0.1 → V0.5 已全部开发完成并通过验证**，左侧 **8 大核心模块（8/8）全部真实上线**，全仓库 **5 套自动化测试文件（19/19 用例）全部通过**，前端生产构建 **0 错误**。

接手开发时请严格遵守本文档第 1 节的**架构与用户红线**，若你在本地环境（如 Codex CLI / ChatGPT Desktop）运行，请先按顺序核对仓库根目录的 7 份记忆文件（`AGENTS.md` → `HANDOFF.md` → `TASKS.md` → `PROJECT.md` → `ARCHITECTURE.md` → `DECISIONS.md` → `CHANGELOG.md`），再从本文档第 6 节的 **V1.0 — Stable Release**（或用户指定的新需求）继续推进。

---

## 1. 必须遵守的用户需求与架构红线（最高优先级）

1. **免 API Key 读取本机账号优先 + 三大公司独立分栏**：
   - 用户明确要求**优先直接读取本机已登录 AI 工具的使用情况**，而非强依赖手填 API Key。
   - 已实现自动扫描本机 `~/.codex`（ChatGPT/Codex 调用与 Plus/Pro `5h` 及 `weekly` 真实剩余额度）、`~/.gemini`（含 `antigravity`、`antigravity-cli` 与 Gemini CLI）、`~/.claude`（Claude Code 会话 JSONL）。
   - 必须按模型实际所属厂商（**OpenAI** · **Google Gemini** · **Anthropic Claude** · **DeepSeek**）精确归类并独立分开展示（例如在 Antigravity 内调用的 `claude-opus-5-5` 必须归入 Anthropic）。
2. **UI 视觉风格要求（深紫曜石遥测风）**：
   - 深色主题采用深紫曜石配色：背景 `#0C0A14`、卡片 `#151222`、悬浮层 `#1D192E`、微光紫色描边 `rgba(167, 139, 250, 0.10 ~ 0.24)`、主强调色 `#8B5CF6`。
   - 核心看板（`TelemetryBoard.tsx`）采用商业级高密度遥测设计：三大公司独立切换卡 + 3 张底部带紫色面积折线（Sparkline）的核心指标卡（请求次数、累计 Token 含缓存命中率、等效美元费用）+ `7 × 36` 圆角紫色用量热力图（支持 `Token / 请求 / 费用` 切换）+ `32` 时间格模型健康时间线 + 底部 **Token 分布 / 费用分布** 双 SVG 多色环形图。
   - 同时保留浅色模式（`.dark` 类切换）与 `zh-CN` / `en-US` 双语支持。
3. **单一写入口与严禁假数据**：
   - **只有 `apps/service` 允许写入 SQLite 数据库**。Electron 桌面端与浏览器扩展只能通过认证后的本地 HTTP / WebSocket / 受限 IPC / Native Messaging 访问。
   - **严禁硬编码静态假数据冒充真实功能**。严格区分实现状态（`implemented` / `partial` / `not_implemented` / `awaiting_provider`）与数据可信度（`reported` / `observed` / `manual` / `estimated` / `unknown`）。
   - **订阅实付账单（`charges`）与公开单价估算费用（`estimated`）必须严格分列**，绝不混加或重复计费；缓存包含语义（`included_in_input` vs `separate`）绝不重复累加到总 Token。
4. **安全、隐私与文件无损边界**：
   - 本地服务默认仅监听 `127.0.0.1`（默认端口 `47821`），强制校验 Bearer Token、`Host` 与 `Origin`。
   - Electron 渲染进程必须保持 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`，严禁暴露通用文件读写或任意命令执行通道。
   - API Key 与扩展令牌一律走 `@nexus-ai/platform-windows` 的 **Windows DPAPI (`CurrentUser`)** 加密保管，日志强制走敏感字段脱敏（`redactValue`）。
   - **严禁覆盖或删除用户已有文件**：工作空间默认纯只读扫描（硬过滤 `.env*`、`*.key`、`*.pem` 等敏感文件），补齐模板强制使用 `{ flag: 'wx' }` 排他创建，移除工作空间仅删除 SQLite 关联记录（`disk_files_deleted: false`）。
5. **Windows 10/11 与 Node.js 24 环境关键踩坑提示**：
   - 本机使用 **Node.js 24 内置 `node:sqlite`**（`DatabaseSync` 与 `backup`），**不要引入 `better-sqlite3`**，避免 Windows C++ 编译失败。
   - 本机 PowerShell 限制 `.ps1` 脚本执行，终端命令请统一使用 **`npm.cmd`** / **`npx.cmd`**（若重装 Electron 二进制遇到 GitHub 连接重置，可设置 `$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`）。
   - Windows 下新版 Node/Electron 直接 `spawn('xxx.cmd')` 会抛 `Error: spawn EINVAL`！启动子进程请使用 `process.execPath`（`node.exe`）直接执行 `.mjs` / `.js` 入口，或像 `@nexus-ai/agent-runtime` 一样对 `.cmd` 包装器做安全解析并通过 **`stdin` 标准输入**传递提示词（绝不把长提示词拼进命令行参数）。

---

## 2. 仓库完整目录结构与核心文件索引

```text
nexus-ai/
├── .agents/rules/
│   └── long-term-development.md      # Antigravity 持久化工作区开发规则
├── packages/
│   ├── contracts/                    # @nexus-ai/contracts — 共享契约层
│   │   └── src/index.ts              # 全量 Zod Schema、DTO、错误码、事件类型、8 模块状态矩阵
│   ├── platform-windows/             # @nexus-ai/platform-windows — Windows 平台层
│   │   └── src/index.ts              # %LOCALAPPDATA%\NexusAI 路径、原子 discovery 文件、DPAPI 凭据库
│   ├── storage/                      # @nexus-ai/storage — SQLite (WAL) 核心存储与计算引擎
│   │   └── src/index.ts              # V1–V7 迁移、Token/费用/额度/遥测核算、DAG/审批、模型目录、提示词、工作空间、自动化引擎
│   ├── providers/                    # @nexus-ai/providers — 数据采集适配器层
│   │   └── src/
│   │       ├── types.ts              # ProviderAdapter 接口契约
│   │       ├── codex-local.ts        # 免密钥读取 ~/.codex 会话 Token/Reasoning 及 ChatGPT Plus 5h/周额度
│   │       ├── gemini-local.ts       # 免密钥读取 ~/.gemini (antigravity / antigravity-cli / gemini-cli) 会话记录
│   │       ├── claude-code.ts        # 免密钥读取 ~/.claude/projects/**/*.jsonl 会话记录
│   │       ├── openai-compatible.ts  # OpenRouter 真实 Key 额度同步与 OpenAI/Anthropic/Gemini/DeepSeek 只读探测
│   │       └── index.ts              # 适配器路由与官方 JSON/CSV 粘贴去重导入解析器
│   └── agent-runtime/                # @nexus-ai/agent-runtime — 智能体进程监管层
│       └── src/index.ts              # 本机 claude/codex/gemini CLI 自动探测、stdin 安全注入、实时日志流、taskkill 进程树终止
├── apps/
│   ├── service/                      # @nexus-ai/service — 本地认证后台服务 (唯一写库进程)
│   │   └── src/
│   │       ├── index.ts              # 服务独立启动入口 (默认开启本机账号与工作空间自动发现)
│   │       ├── server.ts             # 127.0.0.1 HTTP (/v1/*) + WebSocket (/v1/events) + 定时/事件自动化调度器
│   │       ├── event-bus.ts          # 进程内发布订阅事件总线
│   │       └── logger.ts             # JSONL 结构化日志与敏感字段自动脱敏
│   ├── desktop/                      # @nexus-ai/desktop — Electron + React 19 + Tailwind CSS v4 桌面端
│   │   ├── electron/
│   │   │   ├── main.cjs              # Electron 主进程：持久化引导 Token、拉起后台服务、受限命名 IPC、WS 转发、文件夹选择框
│   │   │   └── preload.cjs           # 受限 contextBridge (window.nexus)
│   │   └── src/
│   │       ├── index.css             # 深紫曜石 / 晴空浅色双主题 CSS 变量与毛玻璃卡片样式
│   │       ├── App.tsx               # 顶层布局、实时事件订阅、全局未读通知角标、8 大模块路由
│   │       ├── lib/
│   │       │   ├── api.ts            # NexusBridge 前端统一类型接口 + 浏览器预览 HTTP 回退桥
│   │       │   └── i18n.ts           # 八大模块中英双语元数据与状态标签映射
│   │       └── components/
│   │           ├── Sidebar.tsx       # 左侧分组导航栏、未读通知角标、本地服务实时在线心跳
│   │           ├── TelemetryBoard.tsx# 深紫遥测主看板（三大公司分栏卡、面积折线卡、7×36 热力图、健康时间线、双环形图）
│   │           ├── OverviewView.tsx  # 1. 智枢总览（嵌入 TelemetryBoard + 连接状态 + 实时事件流 + 模块矩阵）
│   │           ├── UsageView.tsx     # 2. 用量分析（4-Tab：Token 遥测/排行、费用对账账本、额度监控、数据源管理 & 导入）
│   │           ├── AgentsView.tsx    # 3. 智能体中心（3-Tab：单任务与三阶段 DAG 流水线编排 + 审批横幅、实时终端监控、CLI 注册探测）
│   │           ├── ModelsView.tsx    # 4. 模型中心（新一代模型目录 + 厂商筛选、2–4 模型横向对比矩阵、透明场景推荐与绑定）
│   │           ├── PromptsView.tsx   # 5. 提示词库（五大场景模板、只追加版本历史与回滚、零落库安全变量渲染、本地规则优化器）
│   │           ├── WorkspacesView.tsx# 6. 工作空间（4-Tab：工程记忆文档查看、多 Agent 版本化上下文清单与派发、进度与目录、关联任务）
│   │           ├── AutomationsView.tsx# 7. 自动化中心（3-Tab：规则引擎与立即运行、通知与 AI 使用日报 Markdown 查看器、去重执行审计）
│   │           └── SettingsView.tsx  # 8. 系统设置（主题/语言、扩展 6 位码配对与撤销、SQLite 在线备份、JSON 导出、脱敏诊断日志）
│   ├── extension/                    # @nexus-ai/extension — Chrome / Edge Manifest V3 浏览器扩展
│   │   ├── manifest.json             # 最小权限声明
│   │   ├── background.js             # Native Messaging 通信转发
│   │   ├── popup.html & popup.js     # 6 位码配对、共享提示词变量渲染一键插入网页输入框、当前页面可见额度同步
│   └── native-host/                  # @nexus-ai/native-host — 浏览器扩展 Native Messaging 本地宿主桥
│       └── src/index.ts              # stdio 长度前缀帧解析、DPAPI 保管扩展 Token、转发至本地服务
├── tests/                            # Vitest 自动化验收测试套件 (5 个文件，19/19 通过)
│   ├── v0_1_foundation.test.ts       # A01 空态诚实性、鉴权/Origin 拦截、日志脱敏、幂等键、在线备份、A06/A09 配对与撤销
│   ├── v0_2_usage_intelligence.test.ts # A02–A05 核算口径、费用分离、多窗口额度、本地 Codex/Claude 适配器、三大公司遥测分栏与权限升级
│   ├── v0_3_agent_management.test.ts # A07 摘要变更审批自动失效、多进程真实 DAG 产物交接、A08 崩溃核查、A10 失败隔离与禁用伪暂停
│   ├── v0_4_intelligence_center.test.ts # 模型改价联动估算、提示词只追加版本、敏感变量零落库、扩展私有模板服务端隔离
│   └── v0_5_workspace_automation.test.ts # A12 只读无损索引/密钥过滤/wx 不覆盖/解绑保留源码、多 Agent 上下文授权隔离、A11 去重与休眠恢复
└── 7 份核心记忆文档：AGENTS.md · HANDOFF.md · TASKS.md · PROJECT.md · ARCHITECTURE.md · DECISIONS.md · CHANGELOG.md
```

---

## 3. 数据库架构速查（SQLite WAL，`CURRENT_SCHEMA_VERSION = 7`）

所有表均定义在 `packages/storage/src/index.ts` 的 `MIGRATIONS` 数组中，按版本号顺序平滑演进：

- **V1 (`v0_1_foundation_schema`)**：
  - `schema_migrations`、`system_meta`、`settings`、`clients`、`pairing_requests`、`connections`、`event_log`（事务发件箱，自增 `sequence` 游标）、`idempotency_requests`、`audit_log`。
- **V2 (`v0_2_usage_intelligence`)**：
  - `accounts`、`usage_facts`（`UNIQUE(connection_id, source, source_record_id)` 幂等去重，含 `token_semantics_json` 与 `measurement`）、`charges`（真实账单/订阅/退款微美元整数存储）、`quota_snapshots`、`price_versions`。
- **V3 (`v0_3_agent_management`)**：
  - `agents`、`tasks`（含 `revision` 与 `operation_digest`）、`task_edges`（DAG 依赖边）、`runs`、`run_logs`、`artifacts`（带 `sha256` 校验）、`approvals`（绑定 `operation_digest`）。
- **V4 (`v0_4_intelligence_center`)**：
  - `models_catalog`、`task_model_bindings`、`prompts`、`prompt_versions`（只追加修订历史 `UNIQUE(prompt_id, version)`）。
- **V5 (`v0_4_2_company_attribution_and_nextgen_pricing`)**：
  - 历史 `usage_facts` 按模型名精确归属至 `openai` / `google` / `anthropic` / `deepseek`。
- **V6 (`v0_4_3_upgrade_models_catalog_to_current_gen`)**：
  - 升级内置模型目录至最新主力阵容（`GPT-6.3 Astra` / `GPT-6.2 Sol` / `Gemini 4 Carbon & Neon & Hydrogen` / `Claude Opus 5.5 & Sonnet 5.5` / `DeepSeek V4 Pro & Flash`），并在 `listModelsCatalog()` 中自动发现本机 `usage_facts` 出现的新模型。
- **V7 (`v0_5_workspaces_and_automations`)**：
  - `tasks` 新增 `workspace_id`、`context_manifest_id` 列；
  - 新增 `workspaces`、`workspace_documents`、`context_manifests`（带 `version`、`sha256`、`authorized_agents_json`）、`automation_rules`、`automation_runs`（带 `dedup_key`）、`notifications`。

---

## 4. 本地后台服务 HTTP & WebSocket 接口速查（`apps/service/src/server.ts`）

所有接口（除配对发起 `/v1/pairing` 与一次性令牌认领 `/v1/pairing/:id/claim` 外）均需 `Authorization: Bearer <token>`：

- **基础与系统**：
  - `GET /v1/health` · `GET /v1/session` · `GET /v1/overview?range=7d`
  - `GET /v1/settings` · `PATCH /v1/settings`（支持 `Idempotency-Key` 与乐观锁 `expected_version`）
  - `GET /v1/clients` · `POST /v1/clients/:id/revoke` · `POST /v1/pairing` · `POST /v1/pairing/:id/decision` · `GET /v1/pairing/:id/claim`
  - `GET /v1/logs?limit=80` · `POST /v1/backup`（SQLite Online Backup）· `POST /v1/export`
  - `WS /v1/events?after=<sequence>`（实时事件流 + 断线游标回放）
- **用量、遥测与本地账号同步**：
  - `GET /v1/usage/telemetry?range=7d&provider=all`（三大公司分栏 + 面积折线 + `7×36` 热力图 + 健康时间线 + 双环形图数据）
  - `GET /v1/usage/summary?range=7d` · `POST /v1/usage/import`
  - `GET /v1/connections` · `POST /v1/connections/discover-local`（免密钥一键扫描同步本机 `.codex`/`.claude`/`.gemini`）
  - `POST /v1/connections` · `POST /v1/connections/:id/sync` · `DELETE /v1/connections/:id`
  - `POST /v1/observations`（浏览器扩展可见页面额度上报）
  - `GET /v1/charges` · `POST /v1/charges` · `GET /v1/quotas` · `POST /v1/quotas` · `GET /v1/prices`
- **智能体与 DAG 任务**：
  - `GET /v1/agents` · `POST /v1/agents/discover` · `POST /v1/agents` · `DELETE /v1/agents/:id`
  - `GET /v1/tasks` · `POST /v1/tasks` · `POST /v1/tasks/pipeline` · `PATCH /v1/tasks/:id` · `POST /v1/tasks/:id/start`
  - `GET /v1/approvals` · `POST /v1/approvals/:id/decision`
  - `GET /v1/runs` · `GET /v1/runs/:id/logs?after=0` · `POST /v1/runs/:id/cancel` · `POST /v1/runs/:id/reconcile` · `GET /v1/artifacts`
- **模型中心与提示词库**：
  - `GET /v1/models` · `POST /v1/models` · `DELETE /v1/models/:id` · `GET /v1/models/recommend` · `POST /v1/models/bindings`
  - `GET /v1/prompts`（扩展端强制只返回 `shared_with_extension=true`）· `POST /v1/prompts` · `PATCH /v1/prompts/:id` · `DELETE /v1/prompts/:id`
  - `GET /v1/prompts/:id/versions` · `POST /v1/prompts/:id/render`（临时变量零落库）· `POST /v1/prompts/optimize`
- **工作空间与自动化中心**：
  - `GET /v1/workspaces` · `POST /v1/workspaces` · `GET /v1/workspaces/:id` · `POST /v1/workspaces/:id/index` · `POST /v1/workspaces/:id/scaffold` · `POST /v1/workspaces/:id/manifests` · `DELETE /v1/workspaces/:id`
  - `GET /v1/automations/rules` · `POST /v1/automations/rules` · `PATCH /v1/automations/rules/:id` · `DELETE /v1/automations/rules/:id` · `POST /v1/automations/rules/:id/run` · `POST /v1/automations/evaluate` · `GET /v1/automations/runs`
  - `GET /v1/notifications` · `POST /v1/notifications/:id/read` · `POST /v1/notifications/read-all`

> **扩展新接口的标准四步法**：
> 1. `packages/contracts/src/index.ts` 定义 Zod Schema 与 TS 类型；
> 2. `packages/storage/src/index.ts` 新增版本化 Migration（如需改表，递增 `CURRENT_SCHEMA_VERSION` 至 `8`）与仓储方法；
> 3. `apps/service/src/server.ts` 暴露 `/v1/...` 路由并校验 Scope；
> 4. 同步在 `apps/desktop/electron/main.cjs`、`preload.cjs`、`apps/desktop/src/lib/api.ts` 暴露命名桥接方法，最后在 React 组件中调用。

---

## 5. 常用开发、测试与启动命令

在 PowerShell 中进入项目目录执行：

```powershell
cd C:\Projects\nexus-ai

# 1. 运行全量自动化测试（当前 5 个测试文件，19/19 通过，耗时 ~1.9s）
npm.cmd test

# 2. 构建桌面端前端生产资源（修改 apps/desktop/src 后必须执行，桌面快捷方式加载的是 dist/）
npm.cmd run build:renderer --workspace=@nexus-ai/desktop

# 3. 启动完整 Electron 桌面端（会自动在后台拉起本地 SQLite 服务）
npm.cmd run start:electron --workspace=@nexus-ai/desktop
```

---

## 6. 下一步待开发任务清单（V1.0 — Stable Release 收官计划）

目前 V0.1–V0.5 全部功能均已落地，接下来建议按以下顺序完成 **V1.0 — Stable Release** 收官：

### Task 1：`Settings` 数据导入恢复与受控清理闭环
- **现状**：`SettingsView.tsx` 已有「创建 SQLite 在线备份（`/v1/backup`）」和「导出 JSON（`/v1/export`）」，但尚未提供 JSON 导入恢复入口与受控清理按钮。
- **目标**：
  1. 新增 `POST /v1/import`（校验 Zod Schema）：支持从 `/v1/export` 导出的 JSON 中安全恢复 `settings`、自定义 `models_catalog`、`prompts`（按标题/ID 合并或新建版本）和 `automation_rules`，**严禁导入任何明文密钥，且绝不清空用户本机已有的 `usage_facts` 历史统计**。
  2. 新增受控清理操作（如「清理已读通知与 30 天前运行日志」），并在 UI 中加入二次确认防护，严禁误删用户工作空间源码或核心账本。

### Task 2：前端代码按需分包优化（消除 Vite Chunk Warning）
- **现状**：`vite build` 目前单包约 `523 kB`（gzip `137 kB`），有一条 `> 500 kB` 提示。
- **目标**：在 `apps/desktop/src/App.tsx` 中对非首页重型模块（`UsageView`、`AgentsView`、`ModelsView`、`PromptsView`、`WorkspacesView`、`AutomationsView`、`SettingsView`）使用 `React.lazy` + `Suspense`（或在 `apps/desktop/vite.config.ts` 中配置 `manualChunks`），将首屏包体积压至 `250 kB` 以内，同时清理不再使用的旧占位组件 `RoadmapModuleView.tsx`。

### Task 3：Windows 桌面端可分发打包脚本（关键工程细节）
- **重要提示**：当前开发态 `apps/desktop/electron/main.cjs` 通过 `node_modules/tsx/dist/cli.mjs` 直接运行 `apps/service/src/index.ts`。如果使用 `electron-builder` 打包为 Windows 安装包（NSIS）或绿色便携版（Portable `.exe`），生产包内不应依赖 `tsx` 编译 TS！
- **推荐方案**：
  1. 为 `@nexus-ai/service`（使用 `esbuild` 或 `tsc`）增加 `build:bundle` 脚本，将服务及 workspace 内部包（`contracts`、`storage`、`providers`、`agent-runtime`、`platform-windows`）打包为单个独立的 `apps/service/dist/service.mjs`（仅保留 Node 内置模块如 `node:sqlite` 为 external）。
  2. 在 `apps/desktop/electron/main.cjs` 的 `startLocalService()` 中优先检测打包后的 `service.mjs`（并使用 `ELECTRON_RUN_AS_NODE=1` + `process.execPath` 启动，这样即使用户电脑没装 Node.js 24，也能直接复用 Electron 35 内置的 Node 运行时！），回退开发态才走 `tsx`。
  3. 配置 `electron-builder` 输出 Windows Portable / NSIS 安装包。

### Task 4：用户与开发者文档 + V1.0 全量验收测试
- 编写 `USER_GUIDE.md`（桌面端八大模块操作指南、本机账号同步说明、Chrome/Edge 扩展加载与配对步骤、备份恢复指南）与 `DEVELOPER.md`（如何新增一个 `ProviderAdapter`、如何接入新 CLI Agent）。
- 新增 `tests/v1_0_release.test.ts` 验证导出 → 导入恢复幂等闭环、全模块健康检查与 `APP_VERSION = '1.0.0'`。
- 同步更新 `TASKS.md`、`CHANGELOG.md`、`HANDOFF.md`、`PROJECT.md` 并执行 `v1.0.0` Git Commit。
