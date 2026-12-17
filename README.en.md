<div align="center">
  <img src="docs/assets/nexus.svg" alt="" width="80">
  <h1>Nexus AI · 智枢</h1>
  <p>A local-first Windows dashboard for AI usage, CLI tasks and reusable prompts.</p>
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="https://github.com/Zmmmmh0122/nexus-ai/releases/latest">Download</a> · <a href="LICENSE">MIT</a>
</div>

If you switch between Codex, Claude Code and Gemini CLI, Nexus AI brings their local usage records into one desktop app. Review token consumption by provider, compare cost estimates with actual charges and approve CLI tasks with the project context you choose.

## Install on Windows x64

- [Setup](https://github.com/Zmmmmh0122/nexus-ai/releases/download/v1.0.0/Nexus-AI-1.0.0-x64-Setup.exe) is the best choice for everyday use and Chrome or Edge integration. Use a dedicated Nexus AI folder.
- [Portable](https://github.com/Zmmmmh0122/nexus-ai/releases/download/v1.0.0/Nexus-AI-1.0.0-x64-Portable.exe) runs without installation. Your data stays in the current Windows profile.
- Both builds are unsigned. Compare `Get-FileHash -Algorithm SHA256 .\Nexus-AI-*.exe` with [SHA256SUMS.txt](https://github.com/Zmmmmh0122/nexus-ai/releases/download/v1.0.0/SHA256SUMS.txt) before running.

The desktop runtime is bundled. Windows 11 x64 has been tested. Windows 10 remains unverified. Create an online SQLite backup in Settings before upgrading.

![Nexus AI template library with version history, local preview and sharing controls](docs/assets/prompts.png)

## What you can do

- **Track usage.** Sync supported local logs without entering an API key. Available fields depend on the source. Estimated API costs, subscriptions and refunds are tracked separately.
- **Run tasks.** Register your local CLI, review the working directory and authorize a task. Follow logs and pass artifacts between stages. Each CLI needs its own installation and account.
- **Reuse prompts.** Edit a template, fill in variables and share selected templates with a paired extension. Insertion leaves the final send action to you.
- **Organize projects.** Link a workspace, control shared context, maintain a model catalog, and review daily reports and quota alerts.

## Privacy and limitations

Nexus AI uses a loopback service and a SQLite database under `%LOCALAPPDATA%\NexusAI`. The app can discover supported local records on startup. External CLIs, connected services and websites may send data to third parties. Review what you share. Browser readings are observations you confirm. Check billing with the provider.

The desktop includes a language switch. Some controls and the extension are in Chinese. The [user guide](USER_GUIDE.md) and [verification report](docs/verification.md) are in Chinese.

## Build locally

Use Git and Node.js 24 on Windows x64.

```powershell
git clone https://github.com/Zmmmmh0122/nexus-ai.git
cd nexus-ai
npm.cmd ci
npm.cmd run verify
npm.cmd run start:electron --workspace=@nexus-ai/desktop
```

Run `npm.cmd run dist:win` to build the installer and portable executable. See the [developer guide](DEVELOPER.md), [contribution guide](CONTRIBUTING.md) and [security policy](SECURITY.md).

Independent project. No affiliation with the providers mentioned above.
