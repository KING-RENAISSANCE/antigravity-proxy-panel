<div align="center">

# Antigravity 内置多源合规代理 & 实时测速控制面板

**Built-in Multi-Source Fail-Closed Proxy Gateway & Visual Control Panel for Google Antigravity**

**简体中文** | **[English](./README.en.md)**

[![Version](https://img.shields.io/badge/version-v2.0.0-blue.svg)](./CHANGELOG.md)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011%20x64-0078D6.svg)](#环境要求)
[![License](https://img.shields.io/badge/license-MIT-10b981.svg)](./LICENSE)
[![Zero Deps](https://img.shields.io/badge/npm%20dependencies-0-22c55e.svg)](#隐私与安全声明)
[![Core](https://img.shields.io/badge/core-Mihomo%20Fail--Closed-a855f7.svg)](#架构原理)

</div>

---

为 **Google Antigravity** 桌面客户端打造**进程级隔离、防直连泄漏（Fail-Closed）的内置多源代理网关与原生 Sidecar 控制面板**。

不仅开箱支持 **Clash 全家桶**，还支持一键扫描并接入 **v2rayN / NekoBox / Hiddify / 任意本地 HTTP & SOCKS5 代理软件**；同时支持直接在软件内面板**手动添加节点（分享链接 / 表单 / YAML / 本地文件）与管理远程订阅**，并提供 **3 种高颜值布局一键切换**。

> **核心承诺**：打开 Antigravity 自动走合规代理，关闭软件自动彻底回收后台进程；**零系统代理污染、零 TUN 冲突、严防中国大陆及不支持地区 IP 直连泄漏**。

---

## 界面预览 / Screenshots

### 1. 多源统一节点控台（顶部胶囊双视图 · 默认布局）
支持按来源分栏（全部 / 外部软件 / 远程订阅 / 手动节点 / 端口通道）与地区筛选，展示 Google Gemini 391KB 真实端到端耗时、首包握手耗时与隔离单节点出口检测。

![节点控台 - 顶部胶囊双视图](./docs/screenshots/dashboard-tabs.png)

### 2. 常用代理软件一键扫描 & 本地端口通道
自动发现本机已安装的 Clash Verge Rev / Mihomo Party / FlClash / Clash Nyanpasu / CFW / v2rayN / NekoBox / Hiddify 与运行端口，支持抽离全部节点离线独立运行，或通过强制真实出口校验挂接本地端口。

![外部代理软件一键扫描与本地端口通道](./docs/screenshots/sources-scanner.png)

### 3. 手动节点四合一导入 & 左侧极客图标栏布局
支持分享链接批量粘贴实时预览（`vless://` / `vmess://` / `trojan://` / `ss://` / `hy2://` / `tuic://` / `socks5://` / `http://` / Base64 / YAML）、主流 7 协议可视化表单与本地文件导入导出。左侧展示可一键切换的 **IDE 极客图标栏（Activity Rail）** 布局。

![手动添加节点 - 左侧极客图标栏布局](./docs/screenshots/manual-nodes-rail.png)

### 4. 毛玻璃滑入抽屉布局（Linear / Raycast 风格）& 远程订阅管理
单页极简控台下，点击来源或添加按钮时从右侧平滑滑出毛玻璃工作抽屉；远程订阅默认严格通过代理拉取，绝不静默直连。

![毛玻璃滑入抽屉 - 远程订阅管理](./docs/screenshots/drawer-subs.png)

---

## 核心特性

### 1. 多源融合：支持主流代理软件 + 通用端口通道

| 代理软件 / 来源 | 自动扫描 | 抽离全部节点（离线可用） | 本地端口挂接（强制出口验真） | 外部全局协同（可选 `auto`） |
| :--- | :---: | :---: | :---: | :---: |
| **Clash Verge Rev** | ✅ | ✅ | ✅ | ✅ |
| **Mihomo Party / Clash Party** | ✅ | ✅ | ✅ | ✅ |
| **FlClash** | ✅ | ✅ | ✅ | ✅ |
| **Clash Nyanpasu** | ✅ | ✅ | ✅ | ✅ |
| **Clash for Windows (CFW)** | ✅ | ✅ | ✅ | ✅ |
| **v2rayN** (`guiNDB.db` / JSON) | ✅ | ✅ | ✅ | — |
| **NekoBox / NekoRay** | ✅ | ✅ | ✅ | — |
| **Hiddify / Sing-box JSON** | ✅ | ✅ | ✅ | — |
| **任意其他软件本地 HTTP/SOCKS5 端口** | ✅ | — | ✅ | — |
| **面板内手动节点 / 远程订阅** | — | ✅ | — | — |

- **脱离外部软件独立运行**：抽离导入的节点运行在 Antigravity 专属的隔离 Mihomo 内核中，关闭外部代理软件依然稳定工作；启动时自动检测外部配置变动同步，运行中毫秒级零中断热重载。
- **多源重名自动防冲突**：不同软件、订阅、手动节点融合到统一节点池中，重名自动追加来源后缀，支持统一优选、故障转移与独立开关。

### 2. 面板内全能手动管理节点 & 远程订阅（四合一）
- **智能批量粘贴 + 实时预览**：支持 `vless://`、`vmess://`、`trojan://`、`ss://`、`hysteria2://` (`hy2://`)、`tuic://`、`socks5://`、`http://`、Base64 订阅文本、Clash YAML 及 Sing-box JSON，粘贴即刻预览解析出的协议与节点数。
- **可视化动态表单 + 高级 YAML 兜底**：覆盖主流 7 大协议（VLESS / VMess / Trojan / Shadowsocks / Hysteria2 / SOCKS5 / HTTP），默认简洁必填 + 可折叠进阶传输/安全参数（TLS / Reality / WS / gRPC / ALPN / Obfs），编辑节点支持滑入抽屉直改完整 YAML。
- **本地文件导入 & 备份导出**：一键导入本地 `.yaml/.yml/.json/.txt`，支持一键导出手动节点 YAML 或全量 JSON 备份。
- **远程机场订阅**：支持 Clash YAML 与 Base64 通用订阅；默认严格通过代理拉取（仅在首次无代理冷启动且用户手动勾选同意时才允许直连），支持手动刷新与可选每 12 / 24 小时后台代理自动更新。

### 3. 断流级防泄漏（Fail-Closed）& 真实端到端测速
- **零 `DIRECT` 外网规则**：内置内核仅放行本机回环（`127.0.0.1` / `localhost`），强制禁用 QUIC 与非代理 UDP WebRTC；任何节点增删改均先经过 `agy-mihomo.exe -t` **原子预检**，坏配置自动拦截回滚，绝不污染当前正常运行的代理。
- **分级合规校验**：外部导入与订阅节点默认应用严格受限地区黑名单；手动节点支持显式勾选「已确认合规海外出口」跳过国内入口中转名称误杀；所有本地端口通道在接入、启用与切换前强制实测真实出站国家 IP，检测到中国大陆/受限地区立即拦截拒绝。
- **零中断单节点隔离出口探测**：内置独立回环探测端口（`127.0.0.1:17899`），点击任意节点的 `🌐` 即可实测该节点的真实出站国家/机房/IP，**完全不影响当前正在进行的 AI 对话**。
- **Gemini 391KB 真实端到端测速**：摒弃虚标 Ping，实测每个节点完整拉取 Google Gemini `discovery` 接口载荷的真实完成耗时，并展示首包握手与完整传输耗时，轻松识破“低 Ping 慢中转”。

### 4. 三态高颜值布局一键切换
面板右上角提供布局切换器（自动记忆偏好），适配宽屏辅助栏与窄屏侧边栏：
1. **顶部胶囊双视图（默认）**：顶部分段胶囊在「节点控台 / 外部软件与端口 / 手动节点 / 远程订阅」间顺滑切换；
2. **毛玻璃滑入抽屉（Linear / Raycast 风格）**：单页极简控台，管理来源或添加节点时右侧平滑滑出全高毛玻璃工作抽屉；
3. **左侧极客图标栏（Activity Rail）**：IDE 风格极窄左侧图标导航，一步直达各模块。

---

## 架构原理

```mermaid
flowchart LR
    AGY["Antigravity (Electron + LS + 终端)"] -->|"127.0.0.1:17897"| SUP["AntigravityProxyLauncher.exe (智能仲裁网关)"]
    PANEL["内置多源控制面板 Sidecar UI"] -->|"多源解析 / 原子预检 / 热重载"| COMP["config-compiler.mjs (proxy-sources.json)"]
    COMP -->|"生成零 DIRECT 合规配置"| MIHOMO["agy-mihomo.exe (独立内核 17898 / 探测口 17899 / API 19097)"]
    SUP -->|"默认多源独立模式"| MIHOMO
    SUP -->|"可选 auto 且外部 Clash 系合规全局"| CLASH["外部 Clash 系 (Verge / Party / FlClash / Nyanpasu)"]
    EXT["外部软件配置 (Clash系 / v2rayN / NekoBox / Hiddify)"] -->|"节点抽离或验真端口"| COMP
    MAN["手动节点 / 分享链接 / 远程订阅"] --> COMP
    MIHOMO -->|"Fail-Closed 合规出口"| OUT["海外合规节点"]
```

---

## 环境要求

- **操作系统**：Windows 10 / Windows 11 (x64)
- **前置软件**：
  - 已安装 **Google Antigravity**
  - **无需强制安装 Clash Verge**：安装脚本会自动从 Clash Verge / Mihomo Party / FlClash / Clash Nyanpasu / v2rayN 中自动复用 Mihomo 内核；若本机均未安装，安装脚本支持一键下载官方开源 Mihomo Release，或手动指定任意 `mihomo.exe`。
- **运行环境**：
  - 系统自带 `.NET Framework 4.x`（Windows 10/11 默认内置，用于零依赖本地编译原生启动器 `AntigravityProxyLauncher.exe`）
  - **Node.js**（推荐 v22.5+，原生内置 `node:sqlite`，开箱直读 v2rayN `guiNDB.db`）

---

## 快速开始

### 一键安装

1. 克隆或下载本仓库到本地任意文件夹；
2. 双击运行根目录下的 **`一键安装.bat`**（或在 PowerShell 中执行 `.\scripts\install.ps1`）；
3. 完全退出并重新打开 Antigravity；
4. 在软件右侧辅助栏点击 **`+` →「代理控制面板」**，或在左侧导航栏点击 **「代理面板」** 即可使用；
5. 点击 **「外部软件与端口 → 开始扫描」** 一键接入本机常用代理软件，或点击右上角 **`+ 添加`** 手动粘贴分享链接 / 表单录入 / 添加远程订阅。

### 命令行安装参数（可选）

> 普通用户直接双击 `一键安装.bat` 即可**全自动检测**本机路径，无需传参。以下参数仅在自动检测不到或需要自定义时**按需单独传入**（请替换为你自己电脑上的实际路径，勿整段照搬）：

```powershell
# 示例 1：手动指定自定义安装路径
.\scripts\install.ps1 -AntigravityExe "C:\Path\To\Antigravity.exe" -MihomoExe "C:\Path\To\mihomo.exe"

# 示例 2：无本地 Mihomo 内核时，通过本地代理自动下载官方开源内核
.\scripts\install.ps1 -AutoDownloadMihomo -DownloadProxy "http://127.0.0.1:你的代理端口"

# 可选开关：-SkipAsarPatch（跳过 app.asar 补丁） / -SkipGlobalMemory（跳过写入全局防直连规则）
```

### 一键卸载还原

完全关闭 Antigravity 后，双击运行 **`一键卸载还原.bat`**（或执行 `.\scripts\uninstall.ps1`），即可自动恢复原始快捷方式、`app.asar` 备份并清理所有插件与运行目录。

---

## 目录结构

```text
├── 一键安装.bat                              # Windows 一键安装入口
├── 一键卸载还原.bat                          # Windows 一键还原入口
├── README.md                                 # 中文说明文档
├── README.en.md                              # English Documentation
├── CHANGELOG.md                              # 版本更新日志
├── LICENSE                                   # MIT 开源协议
├── docs/screenshots/                         # 控制面板实机界面截图
├── launcher/
│   ├── AntigravityProxyLauncher.cs          # 原生无黑框多源代理仲裁网关 & 启动器源码 (C#)
│   └── proxy-settings.example.ini           # 启动器配置文件模板
├── plugin/
│   └── agy-proxy/                           # Antigravity 原生插件包 (v2.0)
│       ├── plugin.json                      # 插件清单
│       ├── assets/logo.svg                  # 插件图标
│       ├── rules/AGENTS.md                  # 防直连与维护前置保护规则
│       └── sidecars/proxy_panel/            # Sidecar 控制面板（零外部 npm 依赖）
│           ├── sidecar.json
│           ├── package.json
│           ├── main.mjs                     # Node.js 后端（多源 CRUD、原子热重载、真延迟测速、隔离探测）
│           ├── index.html                   # 三态布局 UI（顶栏双视图 / 毛玻璃抽屉 / 左侧图标栏）
│           ├── styles.css
│           ├── app.js
│           └── lib/
│               ├── yaml-mini.mjs            # 零依赖 Clash YAML 解析与安全序列化器
│               ├── uri-parser.mjs           # 全协议分享链接 / Base64 / Sing-box / YAML 统一解析器
│               ├── external-clients.mjs     # 主流代理软件自动扫描与解析器（Clash系/v2rayN/NekoBox/Hiddify）
│               ├── config-compiler.mjs      # 多源融合存储、防泄漏出口校验与 Mihomo 配置编译器
│               └── sync-cli.mjs             # 启动器冷启动多源自动同步 CLI
└── scripts/
    ├── install.ps1                          # 多软件内核发现/自动下载、本地编译与插件部署
    ├── uninstall.ps1                        # 还原备份并清理插件与运行目录
    └── patch-asar.mjs                       # 幂等 app.asar 主进程引导注入与恢复脚本
```

---

## 常见问题 (FAQ)

<details>
<summary><strong>1. 我电脑没装 Clash Verge，只用 v2rayN 或只有几条自建节点链接，能用吗？</strong></summary>

完全可以！安装时选择自动下载官方开源 Mihomo 内核（或自动复用 v2rayN 目录里的 `bin\mihomo\mihomo.exe`），打开面板后即可一键扫描导入 v2rayN 的全部节点，或直接粘贴 `vless://` / `hy2://` / `ss://` 链接和填写表单使用。
</details>

<details>
<summary><strong>2. 为什么我手动添加的「广州IEPL-日本」节点被黑名单拦截了？</strong></summary>

默认安全黑名单会拦截节点名称中含国内城市名的条目，防止误选直连节点。若你确认该节点是国内入口中转、真实出口在海外合规地区，添加或编辑时勾选 **「已确认合规海外出口」** 即可放行，并建议点击节点旁的 `🌐` 按钮隔离验证真实出站国家。
</details>

<details>
<summary><strong>3. Antigravity 更新版本后需要重新安装吗？</strong></summary>

从桌面/开始菜单快捷方式启动不受影响；如果希望直接双击 `Antigravity.exe` 也能自动挂载代理，更新 Antigravity 后重新双击运行一次 `一键安装.bat` 即可（不会覆盖你的已有配置与手动节点）。
</details>

---

## 隐私与安全声明

- 本开源仓库**不包含**任何预编译的 `.exe` 二进制文件、第三方 `node_modules` 依赖、订阅链接、节点配置、GeoIP 数据库或用户个人目录路径。
- 启动器在安装时由 Windows 自带 `csc.exe` 从透明开源的 [AntigravityProxyLauncher.cs](./launcher/AntigravityProxyLauncher.cs) 本地现场编译生成。
- 所有节点来源、订阅链接与手动节点仅存储在你本机的 `%USERPROFILE%\.gemini\antigravity\proxy\proxy-sources.json` 中，全部解析、测速与出口校验均在本地完成。

---

## 赞赏支持 & 联系作者

如果这个开源项目帮你省去了繁琐的代理折腾、让你稳定顺畅地用上了 Antigravity，欢迎点一个免费的 **Star ⭐**，也可以请作者喝杯咖啡支持持续维护！

<div align="center">

| 微信支付 (WeChat Pay) | 支付宝 (Alipay) |
| :---: | :---: |
| <img src="./docs/donate/wechat-pay.jpg" width="230" alt="微信收款码" /> | <img src="./docs/donate/alipay.jpg" width="230" alt="支付宝收款码" /> |

</div>

### 联系作者 & 自建 VPS 代理节点

- **作者微信**：`New_Project_V1`
- 作者本人也自建并维护了一套稳定可用的 **VPS 代理节点**，如果你手头正好缺少稳定的海外节点、或者懒得自己折腾搭建，欢迎直接添加微信联系作者。
- **开源社区专属福利**：给本仓库点个 **Star ⭐**，联系作者即可享受 **仅需 5 RMB / 月** 的交流共享价！

---

## 参与贡献 & License

欢迎提交 [Issue](../../issues) 反馈适配新的代理客户端或协议，也欢迎直接提 PR！

本项目基于 [MIT License](./LICENSE) 开源。
