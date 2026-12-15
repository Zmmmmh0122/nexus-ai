# HANDOFF.md — 开发现场与跨会话交接

> 最后更新：2026-12-15 17:02 (+08:00)

## 当前开发版本
- `v0.5.0`

## 当前开发阶段
- **V0.5 — Workspace & Automation（已完成并验证，八大核心模块全部上线）**，下一阶段为 **V1.0 — Stable Release**。

## 已完成的功能
1. **V0.1 Foundation**：Monorepo、SQLite WAL、本地认证 HTTP + WebSocket 服务、Electron 安全桌面端、Chrome/Edge 扩展底座、桌面快捷方式、Antigravity Workspace Rules 与 7 份项目记忆文件。
2. **V0.2 Usage Intelligence（含 V0.4.1–V0.4.2 升级）**：免 API Key 自动读取本机 `.codex`（含 Plus/Pro 5h 与每周额度）、`.gemini`（Antigravity & CLI）、`.claude` 真实账号数据，OpenAI / Google / Anthropic 三大公司独立分栏卡片、深紫遥测面积折线 + `7×36` 热力图 + 模型健康时间线 + 双环形分布图。
3. **V0.3 Agent Management**：`@nexus-ai/agent-runtime` 本机 CLI 探测、`stdin` 安全注入、DAG 协作与版本化产物交接、SHA-256 操作摘要审批失效边界（A07）、崩溃 `reconciling` 核查（A08）、依赖失败隔离（A10）。
4. **V0.4 Intelligence Center（含 V0.4.3 升级）**：新一代主力模型目录（GPT-6.3 Astra / Gemini 4 Carbon & Neon / Claude Opus 5.5 / DeepSeek V4）与本机新模型自动发现、多模型横向对比、五大场景只追加版本提示词库、本地零外发优化器与浏览器扩展快捷插入。
5. **V0.5 Workspace & Automation**：
   - **Workspaces（项目工作空间）**：受控路径只读索引、敏感密钥文件过滤、`TASKS.md` 进度自动解析、`wx` 安全补齐缺失文档、无损解除关联（不删磁盘文件 A12）、带 Agent 授权白名单的版本化 `ContextManifest` 及一键带上下文派发任务。
   - **Automations（自动化与通知中心）**：定时每日 AI 使用与费用 Markdown 日报、订阅额度 80% 水位去重预警、Agent 终态归档、防死循环 Loop Guard、休眠唤醒 `run_once`/`skip` 恢复策略（A11）、外部任务派发强制人工审批、侧边栏与顶栏实时未读通知角标。

## 正在执行的任务
- 无（V0.5 已完成全部开发、测试、前端生产构建、本机数据库升级验证与 Git 提交）。

## 尚未完成的任务
- **V1.0 — Stable Release**：
  - 数据导入恢复与选择性本地数据清理闭环（Settings 增强）。
  - 代码分包构建优化（消除 Vite >500KB chunk 提示）与 Windows 可分发打包脚本（`electron-builder` / 便携版打包配置）。
  - 完善最终用户使用指南（`USER_GUIDE.md`）与开发者扩展指南（`DEVELOPER.md`）并完成 V1.0 全量端到端验收。

## 本次修改的文件
- `packages/contracts/src/index.ts`
- `packages/storage/src/index.ts`
- `apps/service/src/server.ts`
- `apps/desktop/electron/main.cjs`、`apps/desktop/electron/preload.cjs`
- `apps/desktop/src/lib/api.ts`、`apps/desktop/src/components/WorkspacesView.tsx`（新增）、`apps/desktop/src/components/AutomationsView.tsx`（新增）、`apps/desktop/src/components/Sidebar.tsx`、`apps/desktop/src/App.tsx`
- `tests/v0_5_workspace_automation.test.ts`（新增）
- `PROJECT.md`、`ARCHITECTURE.md`、`DECISIONS.md`、`TASKS.md`、`CHANGELOG.md`、`HANDOFF.md`

## 当前存在的问题
- 无阻塞性问题（八大核心模块 8/8 均已真实落地并接入本地 SQLite V7 数据库）。

## 已尝试的解决方案
- 采用 `flag: 'wx'` 原子文件创建与纯数据库解绑策略确保工作空间 100% 零文件破坏风险；采用 `inAutomationHook` + `dedup_key` + `catch_up_policy` 彻底解决自动化递归与休眠唤醒风暴问题。

## 最新测试结果
- `npm.cmd test`：**5 passed (5), 19 passed (19)**（1.89s）。
- `npm.cmd run build:renderer --workspace=@nexus-ai/desktop`：**构建成功**（1613 modules，2.15s，0 errors）。

## 当前 Git 状态
- 分支：`main`，V0.5 Workspace & Automation 已提交，工作树干净。

## 下一步具体执行计划
1. 启动 **V1.0 — Stable Release** 收官整合：在 `SettingsView` 中补齐 JSON 配置导入恢复与受控数据重置功能，优化前端路由懒加载分包。
2. 增加 Windows 桌面端打包配置与一键发布脚本，编写用户与开发者文档，运行全量端到端回归测试并打上 `v1.0.0` 里程碑提交。

## 必须遵守的用户要求
- 优先直接读取本机已登录账号的使用情况，不强依赖 API Key，三大公司数据清晰分开。
- UI 保持深紫曜石遥测级商业软件视觉品质（支持浅色与中英文）。
- 严格遵守 Local-first 与安全隐私边界，严禁使用静态假数据冒充真实功能，严禁覆盖或删除用户已有文件。
- 每次阶段完成后同步维护全部 7 份项目记忆文档并运行自动化测试与 Git Commit。
