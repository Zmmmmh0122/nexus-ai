# Nexus AI（智枢）

**Your Unified AI Command Center**  
*One Platform. Every AI. Infinite Possibilities.*

## 概述

Nexus AI（智枢）是一个面向个人用户的 本地优先的 Windows AI 控制中心，采用 **Electron 桌面应用 + Chrome/Edge 浏览器扩展 + Node.js 本地后台服务** 的三组件解耦架构。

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
└── tests/                 # V0.1–V1.0 自动化单元与集成验收测试
```

## 快速启动

```powershell
# 安装依赖
npm.cmd ci

# 类型检查和全量自动化验收测试
npm.cmd run typecheck
npm.cmd test

# 构建本地服务和前端生产包
npm.cmd run build:service
npm.cmd run build:renderer --workspace=@nexus-ai/desktop

# 一键启动桌面端（自动拉起本地 SQLite 后台服务）
npm.cmd run start:electron --workspace=@nexus-ai/desktop
```

## 当前阶段

详见[项目首页](README.md)和[实测记录](docs/verification.md)。运行 `npm.cmd run verify` 可一次验证类型、测试、扩展语法和三项构建。

**V1.0.0** 提供八个模块、配置迁移与受控历史清理。数据库沿用 SQLite V7。发布版使用 Electron 自带运行时，桌面端和原生桥均无需用户安装 Node.js。外部 Agent 各自需要对应的 CLI 和账号。

在 Windows x64 上运行 `npm.cmd run dist:win` 生成 `release/` 下的便携版、NSIS 安装包和 `win-unpacked` 目录。浏览器配对需要固定位置的安装版或完整解包目录。当前构建未签名，不自动发布。

- [用户指南](USER_GUIDE.md) 覆盖本机同步、八模块、扩展配对和恢复。
- [开发指南](DEVELOPER.md) 说明环境、契约、适配器、CLI、构建与隔离验收。
- [当前交接](HANDOFF.md) 记录验证范围及尚未完成的人工检查。
