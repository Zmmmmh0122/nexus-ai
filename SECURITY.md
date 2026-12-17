# 安全报告 · Security policy

安全问题请使用 GitHub 的 [Report a vulnerability](https://github.com/Zmmmmh0122/nexus-ai/security/advisories/new) 私密提交。若按钮不可用，请只在 Issue 中请求建立私密沟通渠道，省略复现细节和敏感信息。

Please report security issues privately through [GitHub Security Advisories](https://github.com/Zmmmmh0122/nexus-ai/security/advisories/new). If private reporting is unavailable, open an issue requesting a private contact channel without posting technical details.

报告可包含应用版本、Windows 及浏览器版本、影响范围和使用合成数据的最小复现。请勿提供令牌、配对码、数据库、原始会话、个人工作空间或支付信息。

维护以最新稳定版本为主。应用依赖 Windows 用户边界，使用本地数据库和 DPAPI 存储凭据。配置导出及 SQLite 备份仍可能包含私有内容，请自行妥善保存。外部 CLI 能以当前用户权限执行任务，批准前请审阅工作目录和传入的上下文。
