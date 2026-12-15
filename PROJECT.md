# Nexus AI（智枢）

**Your Unified AI Command Center**  
*One Platform. Every AI. Infinite Possibilities.*

## 概述

Nexus AI（智枢）是一个面向个人用户的 Local-first 跨平台 AI 控制中心，采用 **Electron 桌面应用 + Chrome/Edge 浏览器扩展 + Node.js 本地后台服务** 的三组件解耦架构。

核心能力围绕 **Observe（观察）· Control（控制）· Improve（增强）** 建设：
- 统一观察多平台 AI 用量、费用、额度与运行状态（严格区分实测、观测、手动、估算与未知）。
- 统一控制模型、智能体（Claude Code / Codex / Gemini CLI）、任务与审批权限边界。
- 通过提示词模板、工作空间上下文共享与本地自动化提升 AI 工作效率。

## 仓库结构

```text
nexus-ai/
├── packages/
│   ├── contracts/         # 共享 Zod Schema、DTO、协议版本、错误码、事件信封
│   ├── storage/           # SQLite (WAL) V1–V7 持久化、核算引擎、工作空间与自动化仓储
│   ├── providers/         # 免 API Key 本机账号采集 (.codex / .gemini / .claude) 与 API 适配器
│   ├── agent-runtime/     # 本机 CLI 智能体探测、stdin 安全传参与进程树监管
│   └── platform-windows/  # Windows 用户目录、DPAPI 凭据保护与运行时发现文件
├── apps/
│   ├── service/           # 本地后台服务 (127.0.0.1 HTTP + WebSocket + Event Bus + Scheduler)
│   ├── desktop/           # Electron + React 19 + TypeScript + Tailwind CSS v4 桌面端
│   ├── extension/         # Chrome / Edge Manifest V3 浏览器扩展
│   └── native-host/       # 扩展 Native Messaging 本地通信桥
└── tests/                 # V0.1–V0.5 自动化单元与集成验收测试 (19/19)
```

## 快速启动

```powershell
# 安装依赖
npm.cmd install

# 运行全量自动化验收测试
npm.cmd test

# 构建前端生产包
npm.cmd run build:renderer --workspace=@nexus-ai/desktop

# 一键启动桌面端（自动拉起本地 SQLite 后台服务，也可直接双击桌面「Nexus AI（智枢）.lnk」）
npm.cmd run start:electron --workspace=@nexus-ai/desktop
```

## 当前阶段

- **V0.5 — Workspace & Automation（已完成）**：八大核心模块（`Overview` · `Usage` · `Agents` · `Models` · `Prompts` · `Workspaces` · `Automations` · `Settings`）已全部上线并通过自动化测试；下一阶段为 **V1.0 — Stable Release**（端到端打磨、数据导入恢复闭环与 Windows 安装包打包）。
