# HANDOFF.md — 开发现场与跨会话交接

> 2026-12-16（+08:00）。按 `AGENTS.md` 要求结合 Git、代码及测试恢复现场。`CHATGPT_HANDOFF.md` 保留 V0.5 原始交接和第 6 节任务来源。

## 当前开发版本

`v1.0.0`，SQLite V7，协议 V1，配置快照格式 1。仓库在 `C:\Projects\nexus-ai`。`Documents\ChatGPT\Nexus AI` 只有早期架构草案。后续开发请在实际仓库执行。

## 当前开发阶段

V1.0 收官开发和本机发布构建验收已完成。交付本地 Windows x64 构建，未上传发行平台。

## 已完成的功能

- 已有八个模块和本地账号同步保留，历史分期记录见 `TASKS.md` 与 `CHANGELOG.md`。
- `POST /v1/export`、`/v1/import` 和 `/v1/cleanup` 由主桌面调用。恢复支持 V0.5.0 与格式 1，按白名单、事务与幂等键处理。新模板默认私有，新增或修改的 Agent 派发规则需本机重新启用。清理仅删除已读通知及 30 天前运行日志。
- 非首页模块懒加载，Vite 检查首屏静态依赖。服务单文件运行，桌面监听受限 IPC 和认证 WebSocket。扩展宿主随完整应用分发，令牌按扩展 ID 加密保存。
- `npm.cmd run dist:win` 生成 `release/Nexus-AI-1.0.0-x64-Portable.exe`、`release/Nexus-AI-1.0.0-x64-Setup.exe` 和 `release/win-unpacked`。本次另在 `release/SHA256SUMS.txt` 记录摘要。产物按仓库规则不入 Git。

## 正在执行的任务

无后台监控或长期运行任务。已停止隔离验收实例。

## 尚未完成的任务

未执行 Windows 10 实机测试、NSIS 安装与卸载、真实浏览器加载与注册、代码签名或外部发布。现有用户数据、桌面快捷方式和浏览器注册表均未切换。正式对外发版前建议在隔离环境复核这些步骤。

## 本次修改的文件

- `packages/contracts/src/{index,ui}.ts`、`packages/storage/src/index.ts`、`packages/platform-windows/src/index.ts`。
- `apps/service/src/{index,server,logger}.ts`、`apps/service/build.mjs`。
- `apps/desktop` 下主进程、预加载、桥、App、设置、模块标识、Vite 和 electron-builder 配置。移除 `RoadmapModuleView.tsx`。
- `apps/extension` 的清单及弹窗，`apps/native-host` 的启动器、宿主和构建脚本。
- 各 workspace 的包版本、锁文件、根 `tsconfig.json`、V1 测试、Windows 验收脚本与项目文档。

## 当前存在的问题

- 本地 Windows 构建未签名。便携单文件的解压路径不固定，浏览器配对请选择安装版或保留完整解包目录。
- 配置自由文本的凭据检测有识别边界，请勿在提示词中存放密钥。V0.5 客户端的旧引导文件未删除，新版启动后以新令牌替代旧凭据。
- 本轮只用临时数据库和受控数据验证。未在用户真实库运行导入、清理或回退。已存在的数据库和原服务由用户正常启动时升级使用。

## 已尝试的解决方案

- 对齐 Vite 7 和 React 19.2 补丁线，拆出纯 UI 常量与浏览器预览代码，避免引入运行时 Zod。
- 固定 Electron 35.7.5，验证其 Node 22.16.0 支持 `node:sqlite` 与在线备份。用独立 ESM 包消除发行版对全局 Node 和 tsx 的依赖。开发态优先使用构建产物，修改服务后务必重新构建。
- 修复小帧缓冲导致的桥接等待、配对弹窗丢失请求及令牌提前落库。真实浏览器注册须由用户按指南明确执行。

## 最新测试结果

- 接手时 `main` 位于 `df263c5`，原基线 5 个测试文件 19/19 通过，首页 523.06 kB。
- `npm.cmd run typecheck` 通过。`npm.cmd test` 6 个测试文件 **28/28 通过**，含 V1 新增 9 项。
- `npm.cmd run dist:win` 成功，首屏 239.84 kB，gzip 74.81 kB，无超大块警告。安装包提取的 83 个文件与完整解包构建逐项哈希一致。
- `scripts/smoke-windows.py` 在临时目录禁用本机账号采集并从 PATH 排除开发工具。便携版和 NSIS 提取版均通过八模块、鉴权 WebSocket、配置导入、清理取消与确认、在线备份、进程退出。NSIS 提取版还通过原生消息帧、六位码、DPAPI、共享提示词、撤销测试。

## 当前 Git 状态

分支 `main`，里程碑提交主题 `feat(release): v1.0.0 Windows distribution and safe configuration recovery`。以 `git status --short --branch` 和 `git log -1 --oneline` 为准。

## 下一步具体执行计划

1. 阅读 [用户指南](USER_GUIDE.md) 和 [开发指南](DEVELOPER.md)，用 `npm.cmd run typecheck` 及 `npm.cmd test` 复核现场。
2. 如需正式分发，在单独的 Windows 配置中完成安装、升级、卸载和两种浏览器实测，核对签名及重新生成的 SHA-256。不要直接在用户工作机做破坏性回退。

## 必须遵守的用户要求

优先读取本机工具的真实统计，按模型所属厂商分栏，保持紫曜石主题、浅色与中英文。实付与估算分列，未知保持未知。仅服务写库，保持本地认证、最小权限、DPAPI 和日志脱敏。禁止覆盖项目文件，解绑仅改数据库。遵守 `AGENTS.md` 的测试、文档与提交规则。
