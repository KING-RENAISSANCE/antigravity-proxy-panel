<div align="center">

# Antigravity Built-in Multi-Source Proxy & Control Panel

**Process-Isolated, Fail-Closed Multi-Source Proxy Gateway & Visual Sidecar Panel for Google Antigravity**

**[简体中文](./README.md)** | **English**

[![Version](https://img.shields.io/badge/version-v2.0.0-blue.svg)](./CHANGELOG.md)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011%20x64-0078D6.svg)](#requirements)
[![License](https://img.shields.io/badge/license-MIT-10b981.svg)](./LICENSE)
[![Zero Deps](https://img.shields.io/badge/npm%20dependencies-0-22c55e.svg)](#privacy--security)
[![Core](https://img.shields.io/badge/core-Mihomo%20Fail--Closed-a855f7.svg)](#architecture)

</div>

---

A **process-isolated, fail-closed multi-source proxy gateway and native Sidecar control panel** designed specifically for the **Google Antigravity** desktop client on Windows.

Beyond **Clash-family clients**, it automatically discovers and imports nodes from **v2rayN, NekoBox / NekoRay, Hiddify, and any local HTTP / SOCKS5 proxy port**, while also letting you **manually add nodes (share URIs, visual form, YAML, local files) and manage remote subscriptions** directly inside Antigravity — complete with **3 switchable UI layouts**.

> **Core Guarantee**: Launching Antigravity automatically attaches the isolated proxy; closing Antigravity cleanly terminates all helper processes. **Zero Windows system proxy pollution, zero TUN conflicts, and strict fail-closed leak protection.**

---

## Screenshots

### 1. Multi-Source Node Dashboard (Top Segmented Tabs · Default Layout)
Filter by source category (All / External Apps / Subscriptions / Manual / Port Channels) and region, measure real end-to-end 391 KB Gemini API latency (showing both handshake and full transfer times), and run isolated single-node exit IP verification.

![Node Dashboard - Top Segmented Tabs](./docs/screenshots/dashboard-tabs.png)

### 2. One-Click External Proxy Client Scanner & Local Port Channels
Automatically scans installed Clash Verge Rev / Mihomo Party / FlClash / Clash Nyanpasu / CFW / v2rayN / NekoBox / Hiddify instances and open local proxy ports. Extract all nodes to run standalone (even when the external app is closed), or attach any local port with mandatory real exit country verification.

![External Proxy Client Scanner & Local Port Channels](./docs/screenshots/sources-scanner.png)

### 3. 4-in-1 Manual Node Management & Left Activity Rail Layout
Paste share URIs (`vless://`, `vmess://`, `trojan://`, `ss://`, `hy2://`, `tuic://`, `socks5://`, `http://`), Base64 lists, or Clash YAML with live instant preview; or use the 7-protocol visual form / local file importer. Shown here in the switchable **Left Activity Rail (IDE style)** layout.

![Manual Node Management - Left Activity Rail Layout](./docs/screenshots/manual-nodes-rail.png)

### 4. Frosted Glass Slide-Over Drawer Layout (Linear / Raycast Style) & Remote Subscriptions
Keep a clean single-page dashboard while sliding out a frosted-glass workspace sheet from the right on demand. Remote subscriptions strictly fetch via proxy by default (never silently falling back to direct connections).

![Glass Slide-Over Drawer - Remote Subscriptions](./docs/screenshots/drawer-subs.png)

---

## Key Features

### 1. Multi-Source Integration: Popular Proxy Clients + Generic Local Ports

| Proxy Software / Source | Auto-Scan | Full Node Extraction (Works Offline) | Local Port Chaining (Mandatory Exit Check) | External Global Cooperation (Optional `auto`) |
| :--- | :---: | :---: | :---: | :---: |
| **Clash Verge Rev** | ✅ | ✅ | ✅ | ✅ |
| **Mihomo Party / Clash Party** | ✅ | ✅ | ✅ | ✅ |
| **FlClash** | ✅ | ✅ | ✅ | ✅ |
| **Clash Nyanpasu** | ✅ | ✅ | ✅ | ✅ |
| **Clash for Windows (CFW)** | ✅ | ✅ | ✅ | ✅ |
| **v2rayN** (`guiNDB.db` / JSON) | ✅ | ✅ | ✅ | — |
| **NekoBox / NekoRay** | ✅ | ✅ | ✅ | — |
| **Hiddify / Sing-box JSON** | ✅ | ✅ | ✅ | — |
| **Any Local HTTP / SOCKS5 Proxy Port** | ✅ | — | ✅ | — |
| **In-Panel Manual Nodes / Subscriptions** | — | ✅ | — | — |

- **Standalone Execution**: Extracted nodes run inside Antigravity's dedicated isolated Mihomo core (`agy-mihomo.exe`), continuing to work seamlessly even after closing external proxy clients. Startup automatically detects and syncs config changes, while live edits hot-reload with zero dropped sessions.
- **Unified Pool with Auto-Disambiguation**: Nodes from all enabled sources merge cleanly into a single pool with automatic name suffix disambiguation, independent per-source toggles, unified auto-fastest selection, and failover.

### 2. All-in-One Manual Node & Subscription Manager
- **Smart Batch Paste with Live Preview**: Paste `vless://`, `vmess://`, `trojan://`, `ss://`, `hysteria2://` (`hy2://`), `tuic://`, `socks5://`, `http://`, Base64 subscription text, Clash YAML, or Sing-box JSON and instantly preview detected protocols and node counts before saving.
- **Structured Visual Form + Raw YAML Editor**: Covers 7 mainstream protocols (VLESS, VMess, Trojan, Shadowsocks, Hysteria2, SOCKS5, HTTP) with clean core fields, collapsible advanced transport/security parameters (TLS / Reality / WS / gRPC / ALPN / Obfs), and a slide-over raw YAML editor for full customization.
- **Local File Import & Backup Export**: Import local `.yaml` / `.yml` / `.json` / `.txt` files and export manual nodes as Clash YAML or full JSON backup.
- **Remote Subscription Manager**: Supports Clash YAML and Base64 subscription URLs; fetches strictly through the active proxy by default (direct fetch requires explicit cold-start consent checkbox), with manual refresh and optional 12h / 24h proxy-only background updates.

### 3. Fail-Closed Leak Protection & True End-to-End Benchmarking
- **Zero External `DIRECT` Rules**: Only loopback (`127.0.0.1` / `::1` / `localhost`) bypasses the tunnel; QUIC and non-proxied WebRTC UDP are disabled. Every config update passes **atomic `agy-mihomo.exe -t` pre-validation** before replacing the live YAML, so a malformed node can never break your active proxy.
- **Graded Compliance Verification**: External imports and subscriptions apply the restricted-region filter by default; manual nodes support an explicit *"Confirmed Compliant Overseas Exit"* flag for transit-named nodes (e.g., `GZ-IEPL-JP`); all local port channels enforce live real exit IP checks (`cloudflare/cdn-cgi/trace`) rejecting restricted countries before enabling or switching.
- **Zero-Disruption Single-Node Exit Probe**: A dedicated loopback probe listener (`127.0.0.1:17899`) lets you click `🌐` on any node to verify its real exit country, datacenter, and masked IP **without interrupting active AI streams**.
- **True Gemini 391 KB End-to-End Benchmark**: Measures full download completion time of Google Gemini's ~391 KB discovery endpoint (plus first-byte handshake latency), exposing "low-ping, slow-relay" nodes accurately.

### 4. Three Switchable UI Layouts
Toggle anytime from the top-right layout switcher (preference persisted automatically):
1. **Top Segmented Tabs (Default)**: Clean top pill bar switching between Node Dashboard, External Apps & Ports, Manual Nodes, and Remote Subscriptions.
2. **Frosted Glass Slide-Over Drawer (Linear / Raycast style)**: Minimal single-page node dashboard with a smooth right-hand glass management drawer.
3. **Left Activity Rail (IDE style)**: Compact 50px vertical icon rail for single-click navigation across views.

---

## Architecture

```mermaid
flowchart LR
    AGY["Antigravity (Electron + LS + Terminal)"] -->|"127.0.0.1:17897"| SUP["AntigravityProxyLauncher.exe (Supervisor Gateway)"]
    PANEL["Built-in Sidecar Control Panel UI"] -->|"Parse / Atomic Validate / Hot-Reload"| COMP["config-compiler.mjs (proxy-sources.json)"]
    COMP -->|"Fail-Closed YAML (Zero DIRECT)"| MIHOMO["agy-mihomo.exe (Core 17898 / Probe 17899 / API 19097)"]
    SUP -->|"Default Multi-Source Internal Mode"| MIHOMO
    SUP -->|"Optional auto + Verified External Clash Global"| CLASH["External Clash Family (Verge / Party / FlClash / Nyanpasu)"]
    EXT["External Clients (Clash Family / v2rayN / NekoBox / Hiddify)"] -->|"Node Extraction or Verified Port"| COMP
    MAN["Manual Nodes / Share URIs / Remote Subscriptions"] --> COMP
    MIHOMO -->|"Fail-Closed Compliant Egress"| OUT["Verified Overseas Exit"]
```

---

## Requirements

- **OS**: Windows 10 / Windows 11 (x64)
- **Software**:
  - **Google Antigravity** installed
  - **No Clash Verge Required**: The installer automatically discovers an existing Mihomo binary from Clash Verge, Mihomo Party, FlClash, Clash Nyanpasu, or v2rayN. If none is installed, it offers one-click download of the official open-source MetaCubeX/mihomo release or lets you pick any local `mihomo.exe`.
- **Runtime**:
  - Built-in Windows `.NET Framework 4.x` (`csc.exe`, preinstalled on Windows 10/11 to compile the launcher transparently from source)
  - **Node.js** (v22.5+ recommended for native `node:sqlite` support when reading v2rayN `guiNDB.db`)

---

## Quick Start

### One-Click Install

1. Clone or download this repository;
2. Double-click **`一键安装.bat`** (or run `.\scripts\install.ps1` in PowerShell);
3. Fully quit and relaunch Antigravity;
4. Open **`+` → Proxy Control Panel** in the right auxiliary pane (or click **Proxy Panel** in the left sidebar);
5. Click **External Apps & Ports → Scan** to import from installed proxy software, or click **`+ Add`** to paste share links, fill the form, or add subscriptions.

### Optional CLI Parameters

> Most users can simply double-click `一键安装.bat` for **automatic detection** without any flags. Use the optional parameters below only when overriding paths or behavior (replace placeholders with paths on your own machine):

```powershell
# Example 1: Manually specify custom executable paths
.\scripts\install.ps1 -AntigravityExe "C:\Path\To\Antigravity.exe" -MihomoExe "C:\Path\To\mihomo.exe"

# Example 2: Auto-download official Mihomo core via an existing local proxy
.\scripts\install.ps1 -AutoDownloadMihomo -DownloadProxy "http://127.0.0.1:<PORT>"

# Optional switches: -SkipAsarPatch (skip app.asar bootstrap) / -SkipGlobalMemory (skip global anti-leak rules)
```

### One-Click Uninstall & Restore

Close Antigravity completely and double-click **`一键卸载还原.bat`** (or run `.\scripts\uninstall.ps1`) to restore original shortcuts, revert `app.asar` from backup, and clean up all plugin and runtime files.

---

## Project Structure

```text
├── 一键安装.bat                              # Windows one-click installer launcher
├── 一键卸载还原.bat                          # Windows one-click uninstaller & restore
├── README.md                                 # Simplified Chinese documentation
├── README.en.md                              # English documentation
├── CHANGELOG.md                              # Version changelog
├── LICENSE                                   # MIT License
├── docs/screenshots/                         # Sanitized high-DPI UI screenshots
├── launcher/
│   ├── AntigravityProxyLauncher.cs          # Windowless native C# proxy supervisor & launcher
│   └── proxy-settings.example.ini           # Settings INI template
├── plugin/
│   └── agy-proxy/                           # Native Antigravity plugin package (v2.0)
│       ├── plugin.json
│       ├── assets/logo.svg
│       ├── rules/AGENTS.md                  # Fail-closed & maintenance safety rules
│       └── sidecars/proxy_panel/            # Zero-dependency Sidecar control panel
│           ├── sidecar.json
│           ├── package.json
│           ├── main.mjs                     # Node.js backend API, hot-reload, real benchmark & probe
│           ├── index.html                   # 3-layout switchable UI
│           ├── styles.css
│           ├── app.js
│           └── lib/
│               ├── yaml-mini.mjs            # Zero-dependency Clash YAML parser & serializer
│               ├── uri-parser.mjs           # Universal URI / Base64 / Sing-box / YAML parser
│               ├── external-clients.mjs     # Multi-client scanner & parsers (Clash/v2rayN/NekoBox/Hiddify)
│               ├── config-compiler.mjs      # Multi-source store, exit verifier & Mihomo YAML compiler
│               └── sync-cli.mjs             # Cold-start multi-source sync CLI
└── scripts/
    ├── install.ps1                          # Core discovery/download, local C# compile & plugin deploy
    ├── uninstall.ps1                        # Backup restore & cleanup
    └── patch-asar.mjs                       # Idempotent app.asar bootstrap injector & restorer
```

---

## FAQ

<details>
<summary><strong>1. Can I use this without Clash Verge (e.g., with v2rayN or only self-hosted proxy links)?</strong></summary>

Yes! During installation, the script automatically detects Mihomo inside v2rayN (`bin\mihomo\mihomo.exe`) or downloads the official open-source MetaCubeX/mihomo binary. Inside the panel, you can one-click import all nodes from v2rayN or manually paste `vless://` / `hy2://` / `ss://` links and fill in the visual form.
</details>

<details>
<summary><strong>2. Why was my manually added transit node (e.g., "GZ-IEPL-JP") blocked by the region filter?</strong></summary>

By default, the safety filter blocks node names containing mainland city keywords to prevent accidental direct egress. If the node only uses a domestic entry relay and exits cleanly overseas, check **"Confirmed Compliant Overseas Exit"** when adding/editing it, and click `🌐` to verify its actual exit country.
</details>

<details>
<summary><strong>3. Do I need to reinstall after Antigravity updates?</strong></summary>

Launching via Desktop/Start Menu shortcuts continues working automatically. If you also want launching `Antigravity.exe` directly to auto-attach the proxy, simply run `一键安装.bat` again after an Antigravity update (your existing config and manual nodes are preserved).
</details>

---

## Privacy & Security

- This repository contains **zero precompiled `.exe` binaries**, **zero third-party `node_modules` dependencies**, and **zero personal subscriptions, nodes, GeoIP files, or local paths**.
- The native launcher is compiled locally on your machine from transparent source ([AntigravityProxyLauncher.cs](./launcher/AntigravityProxyLauncher.cs)) using Windows' built-in `csc.exe`.
- All proxy sources, subscriptions, and manual nodes are stored exclusively on your local disk at `%USERPROFILE%\.gemini\antigravity\proxy\proxy-sources.json`.

---

## Sponsor & Contact the Author

If this open-source project saved you time and helped you run Antigravity smoothly, please consider giving the repository a **Star ⭐** or buying the author a coffee to support ongoing maintenance!

<div align="center">

| WeChat Pay (微信支付) | Alipay (支付宝) |
| :---: | :---: |
| <img src="./docs/donate/wechat-pay.jpg" width="230" alt="WeChat Pay QR Code" /> | <img src="./docs/donate/alipay.jpg" width="230" alt="Alipay QR Code" /> |

</div>

### Contact & Self-Hosted VPS Proxy

- **Author WeChat**: `New_Project_V1`
- The author also maintains a personal **self-hosted VPS proxy**. If you need a ready-to-use, reliable proxy node, feel free to reach out on WeChat.
- **GitHub Star Perk**: Simply **Star ⭐ this repository** and contact the author on WeChat to get access for just **5 RMB / month**!

---

## Contributing & License

Issues and Pull Requests are welcome (especially adapters for additional proxy clients or protocols)!

Licensed under the [MIT License](./LICENSE).
