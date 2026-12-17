# Nexus AI 1.0 开发指南

## 环境与验证

开发使用 Windows x64、Node.js 24、npm workspaces。先读 `AGENTS.md` 和 `HANDOFF.md`。PowerShell 下在仓库根目录执行以下命令。

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run build:service
npm.cmd run build:desktop
npm.cmd run start:electron --workspace=@nexus-ai/desktop
```

`npm.cmd ci` 用于新检出或可替换依赖的环境。若安装策略跳过 Electron 二进制下载，检查 `node_modules\electron\dist\electron.exe` 和 npm 安装日志。浏览器桥构建还会使用 Windows 自带的 .NET Framework 4.x C# 编译器 `Framework64\v4.0.30319\csc.exe`。

桌面开发态优先加载 `apps/service/dist/service.mjs`。修改服务或内部包后重新运行 `npm.cmd run build:service`。没有构建产物时开发态使用 `node --import tsx`，正式版只加载 `resources/service.mjs`。使用 Vite 热更新可在一个终端执行 `npm.cmd run dev:desktop`，另一个终端指定 `$env:NEXUS_DEV_URL='http://127.0.0.1:5173'` 后启动开发版 Electron。正式版忽略此变量。

测试新流程时使用独立目录和空闲端口。下面的变量仅影响当前终端启动的进程。关闭开发窗口和终端即可结束这次隔离运行。

```powershell
$env:NEXUS_AI_DATA_DIR = Join-Path $env:TEMP ("nexus-dev-" + [guid]::NewGuid())
$env:NEXUS_AUTO_DISCOVER_LOCAL = '0'
$env:NEXUS_SERVICE_PORT = '47831'
npm.cmd run start:electron --workspace=@nexus-ai/desktop
```

开发服务可单独执行 `npm.cmd run dev:service`。连接单独启动的服务时，需让服务和开发版桌面进程继承同一临时 `NEXUS_DESKTOP_TOKEN` 及端口。勿把令牌提交到仓库、传入 URL、写入日志或编进前端。打包后的服务随桌面进程退出。

## 变更路径

1. 在 `packages/contracts/src/index.ts` 定义 Zod 输入、返回类型、权限边界和事件。渲染端只需的纯常量可放 `src/ui.ts`，其他共享类型使用 `import type`，避免把整套校验依赖带进首屏。
2. 在 `packages/storage/src/index.ts` 实现仓储操作。表结构变化须追加迁移、提高 `CURRENT_SCHEMA_VERSION`，明确旧配置的兼容路径。只由服务调用写库操作。批量变更、审计、事件和请求重放记录在同一事务内落库，异常向外传播以整批回滚，提交后再发布事件。
3. 在 `apps/service/src/server.ts` 校验 Host、Origin、身份、权限和请求体。只有主桌面可操作配置导出、恢复与清理。`POST /v1/import` 直接接收导出的 JSON，`POST /v1/cleanup` 仅接收 `{"confirm":true}`。重试同一请求时沿用 `Idempotency-Key`。勿把请求正文写入诊断或错误回包。
4. 依次接入 `apps/desktop/electron/main.cjs`、`preload.cjs`、`src/lib/api.ts`、`src/lib/browser-preview.ts` 和 React 组件。使用命名 IPC，检查主窗口发送者，保留沙箱和上下文隔离。非首页模块由 `React.lazy` 和 `Suspense` 加载。
5. 在 `tests/` 加入真实服务与独立空库测试。跑全量测试和类型检查，重建受影响产物，更新项目文档并提交。

## 新增 ProviderAdapter

从 `packages/providers/src/types.ts` 阅读 `AdapterContext`、`ProbeResult`、`CollectResult`，参考 `claude-code.ts` 或 `openai-compatible.ts`。

1. 先检查 `ProviderIdSchema` 能否代表模型厂商。同一工具可以产生多个厂商的记录。仅当引入新厂商时更新契约、模型归属、遥测与 UI 筛选。来源使用独立的 `source` 标识。
2. 在 `packages/providers/src/` 新建适配器，提供稳定的 `id`、解析器 `version` 和两个异步方法。`probe(ctx)` 仅检查读取条件，返回实际连接状态、详情和 `usage / cost / quota / models` 能力。`collect(ctx)` 返回 `usageFacts`、`quotas` 和不含秘密的 `detail`，不写数据库。
3. 先拆出纯解析函数。每条用量用 `UsageFactInputSchema.parse` 校验，沿用上下文的连接 ID 和账户 ID，保留来源时间、模型、可信度和覆盖度。优先使用上游稳定记录 ID。重复采集依靠 `(connection_id, source, source_record_id)` 去重。缺失数量用 `null`，不要用零代替未知。缓存包含在输入时用 `included_in_input`，独立时用 `separate`。实付账单只进 `charges`。
4. 在 `packages/providers/src/index.ts` 的 `resolveAdapter(provider, source)` 注册分支，放在通用回退之前。在 `UsageView.tsx` 提供连接入口。仅当有明确的免密钥本机数据源时，才加入服务 `discoverAndSyncLocalAccounts` 列表。凭据由服务经 `WindowsCredentialVault` 传入，采集器不得读取浏览器登录数据。
5. 参照 `tests/v0_2_usage_intelligence.test.ts` 构造临时来源并验证空目录、损坏行、重复采集、混合厂商、缓存与推理量语义、过期额度、不同币种及费用分离。使用可公开的合成测试夹具，禁止提交真实会话或密钥。

## 接入 CLI Agent

先用「智能体中心 → 智能体注册中心」选择 `Custom CLI (stdin prompt)`，填写可信可执行文件、固定参数、独立工作目录并开启审批。该入口使用 `POST /v1/agents` 和 `CreateAgentInputSchema`。CLI 应支持非交互式运行，从标准输入接收 UTF-8 任务，读到 EOF 开始处理。请先在测试项目核查该工具的文件和网络权限。

需要内置发现时按以下顺序实施。

1. 如果驱动协议不同，更新 `AgentDriverTypeSchema`、注册界面和服务重新探测逻辑。对于已有协议复用对应类型。将稳定的 `id`、`name`、`driverType`、`executable`、`argsTemplate` 写入 `packages/agent-runtime/src/index.ts` 的 `BUILTIN_CLI_PRESETS`。
2. 核对 `resolveExecutablePath`、`probeAgentExecutable` 的路径解析、版本探测和超时。只声明真实支持的能力。需要特殊退出语义时为该 CLI 实现判定，不能把断连或超时当作完成。
3. 使用 `AgentRuntimeManager` 管理子进程。传入固定参数，任务文本、明确授权的上下文及交接产物由 stdin 传递。Windows 优先直接执行二进制，不能将用户文本拼到批处理命令里。保留操作摘要审批、撤销、失败隔离、取消及重启核查。自动化派发强制审批。
4. 用临时目录和无外部调用的 CLI 测试进程覆盖非零退出、重复启动、审批后改目标、取消、依赖阻塞、崩溃恢复和上下文授权。参考 `tests/v0_3_agent_management.test.ts` 与 `tests/v0_5_workspace_automation.test.ts`。

## 发布与验收

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run dist:win
```

`dist:win` 先通过 esbuild 打包独立服务、构建扩展与 Windows 本地桥，再执行 Vite 和 electron-builder。服务外部依赖只允许 Node 内置模块。首屏静态 JS 合计超过 250,000 字节会让构建失败。`release\` 包含 Portable、NSIS 和完整解包目录。构建禁用自动发布。当前脚本生成未签名版本，发布页提供 SHA-256，可信签名仍待配置。

浏览器宿主位于 `resources\browser`，保留整个目录结构。`NexusHost.exe` 转发浏览器的二进制帧，使用相对位置固定的 `Nexus AI.exe` 加载 `host.mjs`。`--register` 由用户显式执行，限定浏览器、扩展来源与当前用户。常规构建和自动化测试不会修改注册表。手工配对步骤见 [用户指南](USER_GUIDE.md)。

若已安装 Python 3 和 Python Playwright，可直接对交付件执行端到端验证。脚本创建独立数据和浏览器配置目录、使用临时回环端口、禁用本机账号自动扫描并从子进程 PATH 去掉开发工具。它会打开应用并在测试后关闭。无需另行下载 Playwright 浏览器。

```powershell
python scripts/smoke-windows.py "release\win-unpacked\Nexus AI.exe"
python scripts/smoke-windows.py "release\Nexus-AI-1.0.0-x64-Portable.exe"
```

检查八个模块、隔离桥、WebSocket、主题切换、恢复与清理确认、在线备份和退出。解包版还通过真实 stdio 帧验证本地桥、DPAPI、配对、共享模板与撤销。该脚本不执行 Windows 安装向导或浏览器注册。要验证完整用户路径，需在单独的 Windows 测试配置中运行安装和卸载、在 Chrome 与 Edge 中分别加载并配对，再检查撤销后的访问结果。

## 公开发行检查

`npm.cmd run verify` 顺序执行类型检查、Vitest、扩展脚本语法检查、本地服务构建、原生桥构建与渲染构建。安装包使用 `apps/desktop/build/uninstall-list.cjs` 在 afterPack 阶段生成卸载清单。若更换打包器，请复核清单外的辅助文件。依照[实测记录](docs/verification.md)在独立配置中验证安装和浏览器交互。
