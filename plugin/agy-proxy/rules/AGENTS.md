# 本机网络与代理安全铁律（全局长期记忆）

1. **严禁中国大陆 IP 及不支持地区 IP 出站（零直连泄露原则）**
   - 本机 Antigravity 已内置独立合规代理网关（本地代理入口 `http://127.0.0.1:17897`，内置 Mihomo 核心端口 `127.0.0.1:17898`，控制接口 `http://127.0.0.1:19097`）。
   - 执行任何访问外部公网的命令、脚本或工具（包括但不限于 `curl`、`Invoke-RestMethod`、`Invoke-WebRequest`、Node.js、Python、`git` 等）时，**严禁**添加 `--noproxy`、`-NoProxy`、清空 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` 或通过任何其他方式绕过内置代理直接联网，严禁使用中国大陆本机 IP（`CN` / `DIRECT`）或受限不支持地区发出任何数据。
   - **唯一例外**：仅访问本机回环地址（`127.0.0.1`、`localhost`、`::1`，如本地 Language Server、内置 Mihomo 控制器 `19097` 或外部 Clash Verge 控制器 `9097`）时允许使用 `-NoProxy` / 本地直连。

2. **关闭、重启或维护内置代理前的强制安全前置操作**
   - 在任何需要停止、重启或重装本机内置代理（`agy-mihomo.exe` 或 `AntigravityProxyLauncher.exe`）的操作之前，**必须先通过外部 Clash Verge 控制接口（`http://127.0.0.1:9097`）开启外部 Clash Verge 的 `Global`（全局模式）与 `TUN` 模式（`tun.enable: true`）**，并确认其当前全局出口节点为合规非中国大陆节点（例如香港 / 美 / 日 / 新节点）。
   - 只有在确认外部 Clash 全局 TUN 已生效接管后，才允许重启内置代理节点，彻底防止切换瞬间产生任何中国大陆 IP 数据出口。
