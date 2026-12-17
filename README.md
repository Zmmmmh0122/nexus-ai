<div align="center">
  <img src="docs/assets/nexus.svg" width="84" alt="Nexus AI">
  <h1>Nexus AI · 智枢</h1>
  <p>在一台 Windows 电脑上看清 AI 用量，管理命令行任务，复用提示词。</p>
  <p>
    <a href="https://github.com/Zmmmmh0122/nexus-ai/releases/latest"><img alt="下载 v1.0.0" src="https://img.shields.io/badge/Windows_x64-v1.0.0-7651D9?style=flat-square"></a>
    <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-188663?style=flat-square"></a>
    <a href="docs/verification.md"><img alt="Windows 实测" src="https://img.shields.io/badge/Windows_11-verified-2171BD?style=flat-square"></a>
  </p>
  <p><b>简体中文</b> · <a href="README.en.md">English</a> · <a href="USER_GUIDE.md">用户指南</a> · <a href="docs/verification.md">实测记录</a> · <a href="CHANGELOG.md">更新日志</a></p>
</div>

如果你在 **Codex、Claude Code、Gemini CLI** 之间切换，想弄清本周哪些模型消耗了最多 Token、订阅额度还剩多少，或者上一个任务交付了什么，智枢可以把这些信息集中到本机。已有受支持的工具日志时，查看本机用量无需填写 API Key。

## 下载安装

| Windows x64 | 适合谁 |
| --- | --- |
| **[下载安装版](https://github.com/Zmmmmh0122/nexus-ai/releases/download/v1.0.0/Nexus-AI-1.0.0-x64-Setup.exe)** | 日常使用，或需要连接 Chrome / Edge。请选择固定的专用目录。 |
| **[下载便携版](https://github.com/Zmmmmh0122/nexus-ai/releases/download/v1.0.0/Nexus-AI-1.0.0-x64-Portable.exe)** | 想先试用桌面端。双击运行，数据保存在当前 Windows 用户目录。 |
| [SHA-256 校验文件](https://github.com/Zmmmmh0122/nexus-ai/releases/download/v1.0.0/SHA256SUMS.txt) | 两个程序均未签名。请先按[用户指南](USER_GUIDE.md)核对文件。 |

桌面应用自带运行时。运行外部智能体需要自行安装对应 CLI 并登录。已在 Windows 11 x64 实测，Windows 10 仍待验证。升级前请在系统设置创建 SQLite 在线备份。

![智枢提示词库，可选择模板、比较版本、填写变量并控制扩展共享](docs/assets/prompts.png)

## 从一个真实任务开始

1. **看用量。** 打开「用量分析 → 数据源与连接」，同步本机记录。在总览切换厂商和时间范围，查看请求、Token、缓存和费用估算。订阅实付、退款与估算分开核算。
2. **做一次代码审查。** 在提示词库选择 `/review`，填写语言和代码变更，预览后复制。也可以通过[浏览器扩展](USER_GUIDE.md#4-chrome--edge-浏览器扩展)插入页面输入框，由你决定何时发送。
3. **交给本机 CLI。** 在工作空间关联项目，选择允许共享的上下文。在智能体中心检查工作目录、目标和执行权限，再批准任务。实时监控保留日志和交接产物。
4. **回看结果。** 在自动化中心查看用量日报、额度预警和任务完成通知。模型中心支持维护单价和比较候选模型，便于下一次选择。

<details>
<summary><b>查看总览与自动化中心截图</b></summary>

截图来自隔离环境。总览展示尚未连接数据源时的界面，图中的数值不代表真实账户用量。

![尚未连接数据源的总览](docs/assets/overview.png)
![自动化与通知中心的内置规则](docs/assets/automation.png)

</details>

## 数据从哪里来

| 来源 | 能看到什么 | 如何解读 |
| --- | --- | --- |
| 本机工具记录 | Codex、Claude Code、Gemini CLI 及部分 Antigravity 记录中的用量 | 取决于工具实际写出的字段，覆盖范围可能小于平台账单 |
| 账单和用量导入 | JSON / CSV 用量、手工登记的实付和退款 | 估算基于维护的模型单价，实际收费以服务商为准 |
| 浏览器扩展 | 共享模板和你确认过的网页已用百分比 | 仅在主动操作时使用当前标签页，网页观测可能有误 |
| 可选联网功能 | 配置过的服务商接口和外部 CLI | 受各工具的账户、联网和文件访问权限约束 |

智枢默认把数据库、备份和运行数据保存在 `%LOCALAPPDATA%\NexusAI`。本地服务只监听回环地址。浏览器通过本地桥配对，凭据使用 Windows DPAPI 保存。将资料交给第三方 CLI、API 或网页前，请确认允许分享的范围。**请勿在公开 Issue 中上传数据库、配置导出、原始会话或凭据。**

## 从源码运行

使用 Windows x64、Git 和 Node.js 24。首次启动会尝试发现本机工具记录，开发测试可使用[隔离数据目录](DEVELOPER.md)。

```powershell
git clone https://github.com/Zmmmmh0122/nexus-ai.git
cd nexus-ai
npm.cmd ci
npm.cmd run verify
npm.cmd run start:electron --workspace=@nexus-ai/desktop
```

构建 Windows 安装包和便携版使用 `npm.cmd run dist:win`。输出位于 `release/`。

| 参与项目 | 入口 |
| --- | --- |
| 了解设计 | [系统架构](ARCHITECTURE.md) · [技术决策](DECISIONS.md) · [开发指南](DEVELOPER.md) |
| 反馈与贡献 | [提交问题](https://github.com/Zmmmmh0122/nexus-ai/issues/new/choose) · [贡献指南](CONTRIBUTING.md) · [安全报告](SECURITY.md) |
| 版本与许可 | [发行记录](https://github.com/Zmmmmh0122/nexus-ai/releases) · [开发进度](TASKS.md) · [MIT](LICENSE) |

本项目由社区独立开发，与文中提及的 AI 服务商无官方隶属关系。
