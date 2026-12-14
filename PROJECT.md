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
│   ├── storage/           # SQLite (WAL) 持久化、版本化迁移、仓储与事务发件箱
│   └── platform-windows/  # Windows 用户目录、DPAPI 凭据保护与运行时发现文件
├── apps/
│   ├── service/           # 本地后台服务 (127.0.0.1 HTTP + WebSocket + Event Bus)
│   ├── desktop/           # Electron + React + TypeScript + Tailwind CSS 桌面端
│   ├── extension/         # Chrome / Edge Manifest V3 浏览器扩展
│   └── native-host/       # 扩展 Native Messaging 本地通信桥
└── tests/                 # 自动化单元测试与服务集成测试
```

## 快速启动

```powershell
# 安装依赖
npm.cmd install

# 运行自动化测试
npm.cmd test

# 启动本地后台服务
npm.cmd run dev:service

# 启动桌面应用（开发模式）
npm.cmd run dev:desktop
```

## 当前阶段

- **V0.1 — Foundation**：建设中（基础服务、SQLite、认证通信、事件总线、Electron 桌面端八模块导航与系统设置、Chrome/Edge 扩展及 Native Messaging 桥）。
