# HANDOFF.md — 开发现场与跨会话交接

> 最后更新：2026-12-15 11:39 (+08:00)

## 当前开发版本
- `v0.4.0`

## 当前开发阶段
- **V0.4 — Intelligence Center（已完成并验证）**，下一阶段进入 **V0.5 — Workspace & Automation**（最后两个核心业务模块：`Workspaces 工作空间` + `Automations 自动化中心`）。

## 已完成的功能
1. **V0.1 Foundation**：Monorepo、SQLite WAL、本地认证 HTTP + WebSocket 服务、Electron 安全桌面端、Chrome/Edge 扩展底座、桌面快捷方式、Antigravity Workspace Rules 与 7 份项目记忆文件。
2. **V0.2 Usage Intelligence**：`@nexus-ai/providers`（Claude Code 本机 JSONL 采集、OpenRouter 真实额度同步、API 只读探测、JSON/CSV 导入）、SQLite V2 精确核算引擎（A02–A05）、桌面端 `Usage` 4-Tab 交互中心与 `Overview` 图表。
3. **V0.3 Agent Management**：`@nexus-ai/agent-runtime`（本机 CLI 自动探测、安全标准输入传参、实时终端日志流、进程树终止）、SQLite V3 DAG 与显式产物交接、SHA-256 审批失效（A07）、崩溃核查（A08）、依赖隔离（A10）、桌面端 `Agents` 3-Tab 中心。
4. **V0.4 Intelligence Center**：
   - **Models（模型中心）**：跨平台模型目录、自定义模型与单价修订（联动 `Usage` 估算）、2–4 模型横向对比矩阵、透明场景推荐与任务场景偏好绑定。
   - **Prompts（提示词库）**：五大场景模板、只追加版本修订与历史回滚、安全变量渲染（临时变量零落库）、本地零外发规则优化与模型适配。
   - **浏览器扩展联动**：Native Host DPAPI 保存扩展令牌、服务端强制过滤私有模板、扩展弹窗一键填充变量并插入网页输入框（不自动发送）。

## 正在执行的任务
- 无（V0.4 已完成测试、构建与 Git 提交）。

## 尚未完成的任务
- **V0.5 — Workspace & Automation**：
  - `Workspaces`（项目工作空间）：项目根目录关联（绝不覆盖已有文件，移除仅解除关联不删源码 A12）、索引 `PROJECT.md` / `ARCHITECTURE.md` / `TASKS.md` / `CHANGELOG.md` / `DECISIONS.md`、生成带 SHA-256 与版本隔离的受控上下文清单供多 Agent 共享。
  - `Automations`（自动化中心）：定时任务（每日 AI 使用报告）、额度阈值去重预警、Agent 完成/失败通知、防循环与休眠恢复策略（A11）。
- **V1.0 — Stable Release**：八大模块全量打通、权限与导入恢复闭环（A12）、Windows 打包脚本与用户/开发者文档完善。

## 本次修改的文件
- `packages/contracts/src/index.ts`
- `packages/storage/src/index.ts`
- `apps/service/src/server.ts`
- `apps/desktop/electron/main.cjs`、`apps/desktop/electron/preload.cjs`
- `apps/desktop/src/lib/api.ts`、`apps/desktop/src/components/ModelsView.tsx`（新增）、`PromptsView.tsx`（新增）、`Sidebar.tsx`、`RoadmapModuleView.tsx`、`App.tsx`
- `apps/native-host/src/index.ts`、`apps/extension/manifest.json`、`background.js`、`popup.html`、`popup.js`
- `tests/v0_4_intelligence_center.test.ts`（新增）
- `TASKS.md`、`CHANGELOG.md`、`HANDOFF.md`

## 当前存在的问题
- 无阻塞性问题（八大模块已完成 6 个：`Overview`、`Usage`、`Agents`、`Models`、`Prompts`、`Settings`）。

## 已尝试的解决方案
- 所有特性均采用模块化扩展与版本化 SQL 迁移（Schema v1 → v4 平滑升级）。

## 最新测试结果
- `npm.cmd test`：**4 passed (4), 15 passed (15)**（1.56s）。
- `npm.cmd run build:renderer --workspace=@nexus-ai/desktop`：**构建成功**（1611 modules，1.96s，0 errors）。

## 当前 Git 状态
- 分支：`main`，V0.4 Intelligence Center 已完成提交（工作树干净）。

## 下一步具体执行计划
1. 启动 **V0.5 — Workspace & Automation**：新增 SQLite V5 迁移（`workspaces`、`workspace_documents`、`context_manifests`、`automation_rules`、`automation_runs`、`notifications`）。
2. 实现受控项目索引（路径规范化校验、只读索引核心 Markdown 文档、生成供 Agent 任务引用的版本化上下文包，移除工作空间绝不删除用户项目文件 A12）。
3. 实现本地自动化调度引擎（每日 AI 使用报告生成、额度预警去重、Agent 终态通知、重复触发幂等去重 A11）。
4. 上线桌面端 `WorkspacesView.tsx` 与 `AutomationsView.tsx`，完成全部 8 大模块真实交互闭环！

## 必须遵守的用户要求
- UI 保持成熟商业软件的高品质深色优先视觉风格（支持浅色与中英文）。
- 严格遵循 Local-first、安全隐私边界，严禁使用静态假数据冒充真实功能。
- 每次阶段/模块完成后同步维护全部 7 份项目记忆文档并运行自动化测试与 Git Commit。
