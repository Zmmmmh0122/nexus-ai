# Changelog

所有值得注意的变更均记录在此文件中。仅记录已真实交付并验证的功能。

## [1.0.0] - 2026-12-17

### 公开发行修复

- 专用安装路径检查、按构建清单卸载，保留额外文件。智能体注册不再预填本机工程路径。
- 浏览器分开保存配对凭据。撤销后停止插入并清除失效状态。网页额度需要确认，拒绝未知厂商和无效百分比。
- 新增中英文项目入口、MIT 许可证、实测记录、问题模板、贡献和安全报告指南。

### 新功能

- 系统设置支持导入 JSON 和二次确认清理。导入偏好、自定义模型、最新提示词与规则，兼容 V0.5.0 导出。清理只处理已读通知和 30 天前的运行日志。
- 增加 Windows x64 Portable 与 NSIS 构建命令，发布包自带独立服务、原生通信桥、MV3 扩展和用户指南。新增 [开发指南](DEVELOPER.md)。
- 新增 `tests/v1_0_release.test.ts` 和 `scripts/smoke-windows.py`。全量测试 6 个文件 29 项通过，真实 Windows 交付件通过八模块及配置管理验证。

### 变更与修复

- JSON 导出限定在四类配置和格式元数据。排除客户端、连接、事件与工作空间，避免迁移凭据和本机私有路径。重复恢复不会追加相同版本。发生身份冲突时整批回滚。
- 移除旧占位页，懒加载七个非首页模块和浏览器预览桥。首屏 JS 从 523.06 kB 减至 239.84 kB，gzip 74.81 kB。新增 250 kB 静态依赖预算检查，恢复根目录类型检查。
- 桌面引导令牌改为启动时轮换，CLI 子进程不继承该令牌。强制脱敏凭据，扩展配对限制可申请权限和领取有效期。SQLite 不再保存待领取的明文令牌。已升级的浏览器扩展需重新配对。
- 扩展弹窗重新打开时恢复待配对请求。桌面收到请求时刷新授权列表。本地桥按扩展 ID 使用 Windows DPAPI 保管令牌，逐帧刷新管道。

### 验证范围

- Windows 11 x64 已完成安装、同版覆盖、卸载、便携版和 Chrome / Edge 159 受控页面交互。84 个应用文件逐项匹配。[实测记录](docs/verification.md)列出限制。当前构建未签名。

## [0.5.0] - 2026-12-15

### Added
- **上线项目工作空间（Nexus Workspaces）与多 Agent 上下文共享中心**：
  - 新增 SQLite V7 迁移（`workspaces`、`workspace_documents`、`context_manifests` 及任务 `workspace_id` / `context_manifest_id` 关联）。
  - 实现受控目录校验与隐私过滤（自动排除 `.env*`、`*.key`、`*.pem` 等密钥文件），只读索引 `PROJECT.md` / `ARCHITECTURE.md` / `TASKS.md` / `CHANGELOG.md` / `DECISIONS.md` / `AGENTS.md` / `HANDOFF.md` / `README.md`，自动识别技术栈、Git 分支并解析 `TASKS.md` 真实完成进度。
  - 支持 `flag: 'wx'` 安全补齐缺失标准文档（绝不覆盖已有文件），移除工作空间仅解除智枢数据库关联、100% 保留磁盘文件（A12）。
  - 支持构建带 SHA-256 指纹与 Agent 授权白名单（`*` 或指定 Agent）的版本化 `ContextManifest`，支持一键复制跨平台上下文包或直接携带上下文派发受管 Agent 任务。
- **上线自动化与通知日报中心（Nexus Automations & Notification Center）**：
  - 新增 `automation_rules`、`automation_runs`、`notifications` 表及本地定时/事件双驱动调度器，内置 4 条开箱即用规则（每日 AI 使用与费用日报、80% 订阅额度去重预警、Agent 失败提醒、Agent 完成结果归档）。
  - 实现 `dedup_key` + `cooldown_minutes` 幂等去重、Loop Guard 防递归死循环、设备休眠唤醒恢复策略（`run_once` 合并单次补跑 / `skip` 跳过逾期 A11），且自动派发 Agent 任务强制进入人工待审批队列。
  - 上线 `WorkspacesView.tsx`、`AutomationsView.tsx` 及侧边栏/顶栏实时未读通知角标，**八大核心模块全部正式点亮**。
- 新增 `tests/v0_5_workspace_automation.test.ts`（覆盖 A11、A12 及多 Agent 上下文授权注入，全仓库 5 套测试文件共 19/19 用例全部通过）。

## [0.4.3] - 2026-12-15

### Changed
- **升级模型中心（Model Center）至最新一代模型目录 + 本机自动发现机制**：
  - SQLite V6 迁移自动清理旧版上一代内置模型（GPT-4.1 / o3 / Gemini 2.5 / Claude 4 / DeepSeek V3），全面升级为当前主力产品线：**OpenAI GPT-6.3 Astra / GPT-6.2 Sol / GPT-6.2 Astra**、**Google Gemini 4 Carbon / Neon / Hydrogen**、**Anthropic Claude Opus 5.5 / Sonnet 5.5**、**DeepSeek V4 Pro / V4 Flash**。
  - 新增本机使用记录自动发现机制（`listModelsCatalog`）：未来本机 `.codex` / `.gemini` / `.claude` 出现任何新模型时自动入库并关联真实历史调用次数与累计 Token。
  - `ModelsView.tsx` 新增顶部厂商独立筛选栏（OpenAI / Google / Anthropic / DeepSeek），横向对比默认预选三大公司当家旗舰（GPT-6.3 Astra vs Gemini 4 Carbon vs Claude Opus 5.5）。

## [0.4.2] - 2026-12-15

### Fixed
- 修复老数据库升级后 `cli_desktop_primary` 未同步新增权限导致点击同步报错 `Missing connections.manage scope` 的问题（`rotateClientToken` 自动刷新 `DESKTOP_SCOPES`，桌面主进程持久化引导令牌）。
- 修复本机 Gemini 日志仅扫描 `antigravity` 而漏扫 `antigravity-cli`、以及跨工具调用（如在 Antigravity 内调用 `claude-opus-5-5`）未按模型所属公司归类的问题。

### Changed
- **全新深紫遥测仪表盘 UI（对齐参考图设计）与三大公司独立分栏**：
  - 新增 `TelemetryBoard.tsx` 与 `/v1/usage/telemetry` 接口：支持 **OpenAI (ChatGPT / Codex)**、**Google (Gemini)**、**Anthropic (Claude)** 三大公司独立分栏卡片与一键筛选切换。
  - 实现顶部三张带底部紫色面积趋势折线（Sparkline）的核心指标卡（**请求次数 + 成功/错误**、**累计 Token + 输入/输出/缓存命中率**、**等效费用 + 单次均价**）。
  - 实现 **7 × 36 紫色用量热力图**（支持 `Token / 请求 / 费用` 切换与悬停明细）、**32 时间槽模型健康时间线**，以及底部并排的 **Token 分布** 与 **费用分布** 多色 SVG 环形图。

## [0.4.1] - 2026-12-15

### Added
- **免 API Key 本机已登录账号自动识别与同步**：
  - 新增 `codexLocalAdapter`（`packages/providers/src/codex-local.ts`）：直接读取本机 `~/.codex` 会话记录中的真实模型调用（含 `cached_input_tokens` 与 `reasoning_output_tokens`）以及 **ChatGPT Plus / Pro 5 小时与每周订阅剩余额度百分比及重置时间**。
  - 新增 `geminiLocalAdapter`（`packages/providers/src/gemini-local.ts`）：直接读取本机 `~/.gemini`（含 Antigravity 与 Gemini CLI）会话真实 Token 消耗。
  - 本地服务启动时自动发现并同步本机 `.codex`、`.claude`、`.gemini` 三大本地账号，同时在 `Overview` 与 `Usage` 顶栏提供 **「⚡ 一键同步本机账号」** 按钮。
  - 浏览器扩展新增 **「同步当前页面可见额度」**（`/v1/observations`，零 Cookie 读取，采集网页可见百分比额度）。

## [0.4.0] - 2026-12-15

### Added
- 新增 `@nexus-ai/storage` V4 数据库迁移（`models_catalog`、`task_model_bindings`、`prompts`、`prompt_versions`）：
  - 内置 Claude 4 / GPT-4.1 / o3 / Gemini 2.5 / DeepSeek V3 & R1 等模型参数目录，支持自定义模型与单价修订，自动同步 `price_versions` 供 `Usage` 估算联动。
  - 内置编程、研究、学习、分析、写作五大场景提示词模板，采用只追加版本修订机制（支持历史版本对比与恢复为新版）。
  - 实现安全变量渲染（仅替换声明占位符，临时填入的敏感变量绝不落库）及本地零外发规则优化器（支持 Claude XML、o3/R1 推理契约等模型适配）。
- 上线桌面端 **Models（模型中心）** 与 **Prompts（提示词库）** 两大完整交互模块。
- 升级 Chrome/Edge 扩展（`apps/extension` v0.4.0）与 Native Host（`apps/native-host`）：服务端强制隔离未共享模板，支持在弹窗中选择已共享模板、填写变量预览并一键插入当前网页输入框（不自动提交）。
- 新增 `tests/v0_4_intelligence_center.test.ts`（累计 15/15 自动化测试全部通过）。

## [0.3.0] - 2026-12-15

### Added
- 新增 `@nexus-ai/agent-runtime` 智能体运行时管理包：
  - 自动探测本机 PATH 中的 **Claude Code (`claude`)**、**OpenAI Codex (`codex`)**、**Gemini CLI (`gemini`)** 及自定义 CLI 可执行路径与版本。
  - 通过标准输入安全传递任务提示词与上游交接产物（杜绝命令行拼接注入风险与 Windows `.cmd` `EINVAL`），支持 `taskkill /T /F` 进程树终止，并诚实声明标准 CLI `can_pause=false`（A10）。
- 新增 `@nexus-ai/storage` V3 数据库迁移（`agents`、`tasks`、`task_edges`、`runs`、`run_logs`、`artifacts`、`approvals`）：
  - DAG 无环依赖校验、上游失败自动阻塞下游且独立任务继续执行（A10）、上游成功自动打包 SHA-256 版本化 `Artifact` 显式交接给下游任务。
  - 操作摘要 SHA-256 审批绑定：修改任务目标或工作目录后旧审批立即自动失效（A07）。
  - 崩溃恢复核查：服务重启时将上次未收尾运行转入 `reconciling` 等待人工核查，绝不盲目重跑（A08）。
- 上线桌面端 **Agents（智能体中心）** 完整 3-Tab 交互界面（任务编排 & 三阶段多智能体流水线向导、实时终端日志流 & 产物查看器、智能体注册探测中心），并接入 `Overview` 真实运行数与完成任务数。
- 新增 `tests/v0_3_agent_management.test.ts`（覆盖 A07、A08、A10 及多智能体真实进程 DAG 产物交接，累计 13/13 测试全部通过）。

## [0.2.0] - 2026-12-15

### Added
- 新增 `@nexus-ai/providers` 平台适配器框架：支持 **Claude Code 本机 JSONL 日志扫描**、**OpenRouter 真实 Key 额度同步**、**OpenAI / Anthropic / Gemini / DeepSeek / 自定义兼容端点只读连接探测**，以及 **官方 JSON / CSV 去重导入**。
- 新增 `@nexus-ai/storage` V2 数据库迁移（`accounts`、`usage_facts`、`charges`、`quota_snapshots`、`price_versions`）及精确核算引擎：
  - 遵循 Token 包含语义（`cache: included_in_input` 不重复累加，缺失推理量保持未知）。
  - 严格分离已确认实付（订阅 + API 账单 + 退款）与模型估算费用，按币种分列不混加。
  - 多窗口（5h / 周 / 月）额度独立监控、消耗速率与耗尽预测（过期快照自动停止预测）。
- 新增本地服务 `/v1/connections`、`/v1/usage/summary`、`/v1/usage/import`、`/v1/charges`、`/v1/quotas`、`/v1/prices` 接口，API Key 经 Windows DPAPI 加密保管。
- 上线桌面端 **Usage（用量分析）** 完整交互界面与 **Overview（智枢总览）** 真实数据及 SVG 柱状趋势图。
- 新增 `tests/v0_2_usage_intelligence.test.ts`，覆盖 A02–A05 及 Claude Code 适配器（全部 9/9 测试通过）。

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
