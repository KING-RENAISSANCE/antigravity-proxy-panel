# Changelog

All notable changes to this project will be documented in this file.

## [v2.0.0] - 2026-12-05

### Added
- **Multi-Client External Proxy Integration**:
  - Auto-discovery & node extraction for **Clash Verge Rev**, **Mihomo Party (Clash Party)**, **FlClash**, **Clash Nyanpasu**, **Clash for Windows (CFW)**, **v2rayN** (lock-free SQLite `guiNDB.db` / `guiNConfig.json` / `config.json`), **NekoBox / NekoRay**, and **Hiddify / Sing-box JSON**.
  - Generic **Local HTTP / SOCKS5 Port Upstream** channel support for any proxy software, guarded by mandatory real exit country IP verification (`cloudflare/cdn-cgi/trace`, blocking CN/MO/RU/UA/BY/IR/KP/SY/CU).
- **All-in-One Manual Node & Remote Subscription Management**:
  - Live-preview batch parser supporting `vless://`, `vmess://`, `trojan://`, `ss://`, `hysteria2://` (`hy2://`), `tuic://`, `socks5://`, `http://`, Base64 lists, Clash YAML, and Sing-box JSON.
  - Structured visual form covering 7 mainstream protocols (basic required fields + collapsible TLS / Reality / WS / gRPC / ALPN / Obfs parameters) plus full raw YAML editor drawer.
  - Local file import (`.yaml/.yml/.json/.txt`) and one-click YAML / JSON backup export.
  - Remote subscription management with strict proxy-first fetching (explicit consent checkbox required for cold-start direct fetch) and optional 12h/24h background proxy refresh.
- **Unified Multi-Source Engine & Safety Guardrails**:
  - Unified node pool (`proxy-sources.json`) with automatic duplicate name disambiguation, per-source enable/disable/sync/delete, and zero-downtime hot-reload (`PUT /configs?force=true`).
  - Atomic `agy-mihomo.exe -t` pre-validation before replacing live config so malformed nodes can never break active proxy connectivity.
  - Dedicated isolated loopback probe listener (`127.0.0.1:17899` -> `🔍AGY单节点探测`) for zero-disruption single-node real exit IP checks.
  - Graded compliance policy: default blocklist for external/subscription nodes, optional `已确认合规海外出口` override for manual nodes, mandatory live exit IP verification for local port channels.
- **3 Switchable Control Panel Layouts**:
  - One-click layout switcher with persistence: **Top Segmented Tabs** (default), **Glass Slide-Over Drawer (Linear/Raycast style)**, and **Left Activity Rail (IDE style)**.
  - Source category view tabs (`全部节点` / `外部软件` / `远程订阅` / `手动节点` / `端口通道`) on the main dashboard.
- **Clash-Verge-Independent Installer (`install.ps1`)**:
  - Multi-client Mihomo binary discovery across Clash Verge, Mihomo Party, FlClash, Clash Nyanpasu, and v2rayN, with optional one-click download of official MetaCubeX/mihomo release or custom local path.

### Changed
- Default `ChannelPolicy` updated to `internal` (unified multi-source core active by default; unchecking「强制独立内核」switches to `auto` multi-Clash global cooperation).
- Upgraded `AntigravityProxyLauncher.cs` to invoke startup multi-source sync (`sync-cli.mjs`), support multi-Clash external targets, and emit a fail-closed empty config on cold start.

## [v1.0.0] - 2026-04-01

### Added
- Initial release: process-level fail-closed proxy supervisor (`AntigravityProxyLauncher.cs`) integrated with Clash Verge Rev, native Sidecar real-latency control panel (391KB Gemini discovery benchmark), one-click Windows install/uninstall scripts, and idempotent `app.asar` bootstrap patcher.
