# HANDOFF.md — 开发现场与跨会话交接

> 最后更新：2026-12-15 11:22 (+08:00)

## 当前开发版本
- `v0.3.0`

## 当前开发阶段
- **V0.3 — Agent Management（已完成并验证）**，下一阶段进入 **V0.4 — Intelligence Center（Model Center & Prompt Center）**。

## 已完成的功能
1. **V0.1 Foundation**：Monorepo、SQLite WAL、本地认证 HTTP + WebSocket 服务、Electron 安全桌面端、Chrome/Edge 扩展、桌面快捷方式、Antigravity Workspace Rules 与 7 份项目记忆文件。
2. **V0.2 Usage Intelligence**：`@nexus-ai/providers`（Claude Code 本机 JSONL 采集、OpenRouter 真实额度同步、API 只读探测、JSON/CSV 导入）、SQLite V2 精确核算引擎（A02–A05）、桌面端 `Usage` 4-Tab 交互中心与 `Overview` 图表。
3. **V0.3 Agent Management**：
   - `@nexus-ai/agent-runtime`：本机 `claude` / `codex` / `gemini` 及自定义 CLI 自动探测、安全标准输入传参、实时 `stdout/stderr` 流采集、`taskkill` 进程树终止、诚实禁用非协议暂停（A10）。
   - `@nexus-ai/storage` V3 迁移：DAG 无环依赖与显式版本化 `Artifact` 交接、操作摘要 SHA-256 审批失效机制（A07）、崩溃重启 `reconciling` 核查（A08）。
   - 桌面端 `Agents` 完整 3-Tab 界面（任务编排 & 多智能体三阶段协作流水线、实时终端监控 & 交接产物预览、智能体注册中心）。

## 正在执行的任务
- 无（V0.3 已完成测试、构建与 Git 提交）。

## 尚未完成的任务
- **V0.4 — Intelligence Center**：
  - `Models`（模型中心）：跨平台模型目录、搜索/分类、能力矩阵、价格管理、模型对比与建议（不自动切号扣费）。
  - `Prompts`（提示词中心）：场景模板（编程/研究/学习/分析/写作）、只追加版本修订历史、变量安全替换、本地规则优化，以及与浏览器扩展共享模板快捷插入！
- **V0.5 — Workspace & Automation**：项目工作空间上下文清单共享（`PROJECT.md` 等索引）与定时报告/额度预警自动化引擎（A11、A12）。
- **V1.0 — Stable Release**：全模块整合、权限与隐私完善、Windows 打包与全量验收。

## 本次修改的文件
- `packages/contracts/src/index.ts`
- `packages/storage/src/index.ts`
- `packages/agent-runtime/*`（新增）
- `apps/service/package.json`、`apps/service/src/server.ts`
- `apps/desktop/electron/main.cjs`、`apps/desktop/electron/preload.cjs`
- `apps/desktop/src/lib/api.ts`、`apps/desktop/src/components/AgentsView.tsx`（新增）、`Sidebar.tsx`、`RoadmapModuleView.tsx`、`App.tsx`
- `tests/v0_3_agent_management.test.ts`（新增）
- `TASKS.md`、`CHANGELOG.md`、`HANDOFF.md`

## 当前存在的问题
- 无阻塞性问题。

## 已尝试的解决方案
- 在 `AgentRuntimeManager.shutdownAll()` 中增加了 `shuttingDown` 保护与子进程退出等待，彻底消除了测试收尾关闭 SQLite 时的异步日志写入竞态。

## 最新测试结果
- `npm.cmd test`：**3 passed (3), 13 passed (13)**（V0.1 5 项 + V0.2 4 项 + V0.3 4 项，1.58s）。
- `npm.cmd run build:renderer --workspace=@nexus-ai/desktop`：**构建成功**（1609 modules，2.03s，0 errors）。

## 当前 Git 状态
- 分支：`main`，V0.3 Agent Management 已完成提交（工作树干净）。

## 下一步具体执行计划
1. 启动 **V0.4 — Intelligence Center**：新增 SQLite V4 迁移（`models`、`prompts`、`prompt_versions`、`prompt_uses`）与内置多供应商模型能力目录 + 五大场景提示词模板。
2. 实现 `/v1/models`（搜索/筛选/价格编辑/对比/只读探测）与 `/v1/prompts`（创建/只追加版本修订/变量渲染/本地优化/共享给浏览器扩展）。
3. 升级桌面端 `ModelsView.tsx` 与 `PromptsView.tsx`，并打通 `apps/extension` 弹窗一键读取已共享提示词并插入当前网页输入框！

## 必须遵守的用户要求
- UI 保持成熟商业软件的高品质深色优先视觉风格（支持浅色与中英文）。
- 严格遵循 Local-first、安全隐私边界，严禁使用静态假数据冒充真实功能。
- 每次阶段/模块完成后同步维护全部 7 份项目记忆文档并运行自动化测试与 Git Commit。
