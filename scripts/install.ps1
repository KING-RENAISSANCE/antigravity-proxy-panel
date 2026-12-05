<#
.SYNOPSIS
    Antigravity 内置多源合规代理 & 实时测速控制面板 一键安装脚本 (Windows)
    支持 Clash 全家桶 / v2rayN / NekoBox / Hiddify / 本地端口 / 远程订阅 / 手动添加节点
#>
param(
    [string]$AntigravityExe = "",
    [string]$VergeAppDir = "",
    [string]$VergeDataDir = "",
    [string]$MihomoExe = "",
    [string]$DownloadProxy = "",
    [switch]$AutoDownloadMihomo,
    [switch]$SkipAsarPatch,
    [switch]$SkipGlobalMemory,
    [switch]$ForceConfig
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ProxyRoot = Join-Path $env:USERPROFILE ".gemini\antigravity\proxy"
$MihomoData = Join-Path $ProxyRoot "mihomo-data"
$BackupDir = Join-Path $ProxyRoot "backup"
$PluginDst = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-proxy"
$PanelDirDst = Join-Path $PluginDst "sidecars\proxy_panel"
$GlobalMemoryPath = Join-Path $env:USERPROFILE ".gemini\config\GEMINI.md"

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "  [WARN] $msg" -ForegroundColor Yellow }

function Copy-FileShared($src, $dst) {
    $inFs = [System.IO.File]::Open($src, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    $outFs = [System.IO.File]::Open($dst, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
    try { $inFs.CopyTo($outFs) } finally { $outFs.Close(); $inFs.Close() }
}

function Find-AntigravityExe {
    if ($AntigravityExe -and (Test-Path $AntigravityExe)) { return $AntigravityExe }

    $desktopDir = [Environment]::GetFolderPath('Desktop')
    $sh = New-Object -ComObject WScript.Shell
    foreach ($lnk in @(
        (Join-Path $desktopDir "Antigravity.lnk"),
        "$env:USERPROFILE\Desktop\Antigravity.lnk",
        "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Antigravity.lnk"
    ) | Select-Object -Unique) {
        if (Test-Path $lnk) {
            $sc = $sh.CreateShortcut($lnk)
            if ($sc.TargetPath -and ($sc.TargetPath -match 'Antigravity\.exe$') -and (Test-Path $sc.TargetPath)) {
                return $sc.TargetPath
            }
            if ($sc.WorkingDirectory) {
                $cand = Join-Path $sc.WorkingDirectory "Antigravity.exe"
                if (Test-Path $cand) { return $cand }
            }
        }
    }

    foreach ($p in @(
        "$env:LOCALAPPDATA\Programs\Antigravity\Antigravity.exe",
        "$env:ProgramFiles\Antigravity\Antigravity.exe",
        "D:\Programs\antigravity\Antigravity.exe",
        "D:\Program Files\Antigravity\Antigravity.exe",
        "C:\Programs\Antigravity\Antigravity.exe"
    )) {
        if (Test-Path $p) { return $p }
    }

    $manual = Read-Host "未自动检测到 Antigravity.exe，请输入其完整路径"
    $manual = $manual.Trim('"', "'", ' ')
    if (-not (Test-Path $manual)) { throw "找不到文件: $manual" }
    return $manual
}

function Find-OptionalVergeAppDir {
    if ($VergeAppDir -and (Test-Path $VergeAppDir)) { return $VergeAppDir }
    foreach ($d in @(
        "$env:ProgramFiles\Clash Verge",
        "$env:LOCALAPPDATA\Programs\Clash Verge",
        "D:\Program Files\Clash Verge",
        "C:\Program Files\Clash Verge",
        "D:\Programs\Clash Verge"
    )) {
        if (Test-Path (Join-Path $d "verge-mihomo.exe")) { return $d }
    }
    return ""
}

function Find-OptionalVergeDataDir {
    if ($VergeDataDir -and (Test-Path $VergeDataDir)) { return $VergeDataDir }
    $defaultDir = Join-Path $env:APPDATA "io.github.clash-verge-rev.clash-verge-rev"
    if (Test-Path $defaultDir) { return $defaultDir }
    return ""
}

function Find-AnyLocalMihomoExe($vergeApp) {
    if ($MihomoExe -and (Test-Path $MihomoExe)) { return $MihomoExe }

    $candidates = @()
    if ($vergeApp) {
        $candidates += (Join-Path $vergeApp "verge-mihomo.exe")
        $candidates += (Join-Path $vergeApp "verge-mihomo-alpha.exe")
        $candidates += (Join-Path $vergeApp "mihomo.exe")
    }
    $candidates += @(
        "$env:ProgramFiles\Clash Verge\verge-mihomo.exe",
        "$env:LOCALAPPDATA\Programs\Clash Verge\verge-mihomo.exe",
        "D:\Program Files\Clash Verge\verge-mihomo.exe",
        "$env:ProgramFiles\Mihomo Party\resources\sidecar\mihomo.exe",
        "$env:ProgramFiles\Clash Party\resources\sidecar\mihomo.exe",
        "$env:LOCALAPPDATA\Programs\mihomo-party\resources\sidecar\mihomo.exe",
        "$env:LOCALAPPDATA\Programs\clash-party\resources\sidecar\mihomo.exe",
        "D:\Program Files\Mihomo Party\resources\sidecar\mihomo.exe",
        "D:\Program Files\Clash Party\resources\sidecar\mihomo.exe",
        "$env:ProgramFiles\FlClash\FlClashCore.exe",
        "$env:LOCALAPPDATA\Programs\FlClash\FlClashCore.exe",
        "D:\Program Files\FlClash\FlClashCore.exe",
        "$env:ProgramFiles\Clash Nyanpasu\mihomo.exe",
        "$env:LOCALAPPDATA\Programs\Clash Nyanpasu\mihomo.exe",
        "$env:APPDATA\v2rayN\bin\mihomo\mihomo.exe",
        "C:\v2rayN\bin\mihomo\mihomo.exe",
        "D:\v2rayN\bin\mihomo\mihomo.exe",
        "D:\Programs\v2rayN\bin\mihomo\mihomo.exe"
    )

    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) { return $c }
    }

    # Check if an existing agy-mihomo.exe was already deployed previously
    $existingCore = Join-Path $ProxyRoot "agy-mihomo.exe"
    if (Test-Path $existingCore) { return $existingCore }

    return ""
}

function Download-OfficialMihomoCore($dstExe) {
    $apiUrl = "https://api.github.com/repos/MetaCubeX/mihomo/releases/latest"
    $curlArgs = @("-s", "-S", "-L", "--max-time", "25", "-H", "User-Agent: AGY-Proxy-Installer")
    if ($DownloadProxy) {
        $curlArgs += @("-x", $DownloadProxy)
    }
    $relJson = & curl.exe @curlArgs $apiUrl
    if ($LASTEXITCODE -ne 0 -or -not $relJson) {
        throw "获取 GitHub 最新 Mihomo Release 失败，请检查网络或通过 -DownloadProxy 指定本地代理端口（如 http://127.0.0.1:10809）"
    }
    $rel = ($relJson -join "`n") | ConvertFrom-Json
    $asset = $rel.assets | Where-Object { $_.name -match '^mihomo-windows-amd64-compatible-v.*\.zip$' } | Select-Object -First 1
    if (-not $asset) {
        $asset = $rel.assets | Where-Object { $_.name -match '^mihomo-windows-amd64-v.*\.zip$' -and $_.name -notmatch 'go1' } | Select-Object -First 1
    }
    if (-not $asset) {
        throw "未在最新 Release 中找到 windows-amd64 安装包"
    }

    $tmpZip = Join-Path $env:TEMP ("agy-mihomo-" + [Guid]::NewGuid().ToString("N") + ".zip")
    $tmpDir = Join-Path $env:TEMP ("agy-mihomo-ext-" + [Guid]::NewGuid().ToString("N"))
    Write-Ok "正在下载官方内核: $($asset.name) ..."
    $dlArgs = @("-s", "-S", "-L", "--max-time", "120", "-o", $tmpZip)
    if ($DownloadProxy) { $dlArgs += @("-x", $DownloadProxy) }
    & curl.exe @dlArgs $asset.browser_download_url
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tmpZip)) {
        throw "下载 Mihomo 内核失败"
    }

    try {
        Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
        $exe = Get-ChildItem -Path $tmpDir -Filter "*.exe" -Recurse | Select-Object -First 1
        if (-not $exe) { throw "压缩包中未找到 .exe 文件" }
        Copy-FileShared $exe.FullName $dstExe
        Write-Ok "已下载并部署官方 Mihomo 内核 -> $dstExe"
    } finally {
        Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
        Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Antigravity 内置多源合规代理 & 控制面板 安装程序" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

Write-Step "1/6 检测本机 Antigravity 与多代理软件环境"
$detectedAgyExe = Find-AntigravityExe
$detectedAgyDir = Split-Path -Parent $detectedAgyExe
$detectedVergeApp = Find-OptionalVergeAppDir
$detectedVergeData = Find-OptionalVergeDataDir
$detectedCore = Find-AnyLocalMihomoExe $detectedVergeApp

$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "未找到 .NET Framework 4.x 编译器: $csc"
}

Write-Ok "Antigravity: $detectedAgyExe"
if ($detectedVergeApp) { Write-Ok "检测到 Clash Verge: $detectedVergeApp" }
if ($detectedCore) {
    Write-Ok "自动复用本机 Mihomo 内核: $detectedCore"
} else {
    Write-Warn "未在本机 Clash Verge / Mihomo Party / FlClash / Nyanpasu / v2rayN 中检测到 Mihomo 内核"
}

Write-Step "2/6 准备独立隔离的 Mihomo 内核运行环境"
New-Item -ItemType Directory -Path $ProxyRoot, $MihomoData, $BackupDir -Force | Out-Null

# 停止旧启动器进程以便更新
Get-Process | Where-Object { $_.Name -like "AntigravityProxyLauncher*" -or $_.Name -eq "agy-mihomo" } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 400

$coreDst = Join-Path $ProxyRoot "agy-mihomo.exe"
if ($detectedCore) {
    if ($detectedCore -ne $coreDst) {
        Copy-FileShared $detectedCore $coreDst
    }
} else {
    $wantDownload = $AutoDownloadMihomo.IsPresent
    if (-not $wantDownload) {
        Write-Host ""
        Write-Host "  本机未发现现有 Mihomo 内核，请选择获取方式：" -ForegroundColor Yellow
        Write-Host "    [1] 自动从 GitHub 下载官方开源 Mihomo 内核（推荐）"
        Write-Host "    [2] 手动输入本地 mihomo.exe 文件路径"
        Write-Host "    [3] 稍后在面板「外部软件与端口」中再指定"
        $choice = Read-Host "  请输入选项 (1/2/3，默认 1)"
        if ([string]::IsNullOrWhiteSpace($choice) -or $choice -eq "1") {
            $wantDownload = $true
        } elseif ($choice -eq "2") {
            $manualCore = (Read-Host "  请输入本地 mihomo.exe 完整路径").Trim('"', "'", ' ')
            if (Test-Path $manualCore) {
                Copy-FileShared $manualCore $coreDst
                $detectedCore = $manualCore
                Write-Ok "已复制自定义内核: $manualCore"
            } else {
                Write-Warn "找不到指定路径，已跳过内核复制（可稍后在面板中指定）"
            }
        }
    }
    if ($wantDownload) {
        try {
            Download-OfficialMihomoCore $coreDst
            $detectedCore = $coreDst
        } catch {
            Write-Warn "自动下载内核失败: $($_.Exception.Message)"
            Write-Warn "仍将继续安装面板与启动器，你可稍后在面板底部手动指定 mihomo.exe"
        }
    }
}

# 从所有常见 Clash 系数据目录同步 GeoIP 资源（如有）
$geoSearchDirs = @(
    $detectedVergeData,
    "$env:APPDATA\mihomo-party",
    "$env:APPDATA\clash-party",
    "$env:APPDATA\com.follow.clash",
    "$env:APPDATA\clash-nyanpasu",
    "$env:USERPROFILE\.config\clash"
) | Where-Object { $_ -and (Test-Path $_) }

foreach ($geo in @("Country.mmdb", "geoip.dat", "geosite.dat")) {
    foreach ($dir in $geoSearchDirs) {
        $gSrc = Join-Path $dir $geo
        if (Test-Path $gSrc) {
            Copy-FileShared $gSrc (Join-Path $MihomoData $geo)
            break
        }
    }
}

# 提取官方图标
Add-Type -AssemblyName System.Drawing
$icoPath = Join-Path $ProxyRoot "antigravity.ico"
$icon = [System.Drawing.Icon]::ExtractAssociatedIcon($detectedAgyExe)
$icoStream = [System.IO.File]::Create($icoPath)
try { $icon.Save($icoStream) } finally { $icoStream.Close() }

# 生成配置文件（如已有则保留用户自定义，只补充新增缺省键）
$iniDst = Join-Path $ProxyRoot "proxy-settings.ini"
if ($ForceConfig -or -not (Test-Path $iniDst)) {
    $tpl = Get-Content (Join-Path $RepoRoot "launcher\proxy-settings.example.ini") -Raw -Encoding UTF8
    $tpl = $tpl -replace '(?m)^AntigravityExe=.*$', "AntigravityExe=$detectedAgyExe"
    $tpl = $tpl -replace '(?m)^VergeDataDir=.*$', "VergeDataDir=$detectedVergeData"
    $tpl = $tpl -replace '(?m)^VergeAppDir=.*$', "VergeAppDir=$detectedVergeApp"
    $tpl = $tpl -replace '(?m)^MihomoExe=.*$', "MihomoExe=$detectedCore"
    $tpl = $tpl -replace '(?m)^ProxyPanelDir=.*$', "ProxyPanelDir=$PanelDirDst"
    [System.IO.File]::WriteAllText($iniDst, $tpl, (New-Object System.Text.UTF8Encoding($false)))
    Write-Ok "已生成配置文件: $iniDst"
} else {
    Write-Ok "保留已有配置文件: $iniDst"
}

Write-Step "3/6 安装 Antigravity 原生插件「代理控制面板」"
New-Item -ItemType Directory -Path $PluginDst -Force | Out-Null
Copy-Item -Path (Join-Path $RepoRoot "plugin\agy-proxy\*") -Destination $PluginDst -Recurse -Force
Write-Ok "插件已部署至: $PluginDst"

if (-not $SkipGlobalMemory) {
    $ruleSrc = Join-Path $RepoRoot "plugin\agy-proxy\rules\AGENTS.md"
    $ruleContent = Get-Content $ruleSrc -Raw -Encoding UTF8
    $markerHeading = "# 本机网络与代理安全铁律"
    New-Item -ItemType Directory -Path (Split-Path -Parent $GlobalMemoryPath) -Force | Out-Null
    if (-not (Test-Path $GlobalMemoryPath)) {
        [System.IO.File]::WriteAllText($GlobalMemoryPath, $ruleContent, (New-Object System.Text.UTF8Encoding($false)))
        Write-Ok "已写入全局长期记忆规则: $GlobalMemoryPath"
    } elseif (-not ((Get-Content $GlobalMemoryPath -Raw -Encoding UTF8) -match [regex]::Escape($markerHeading))) {
        Add-Content -Path $GlobalMemoryPath -Value ("`r`n`r`n" + $ruleContent) -Encoding UTF8
        Write-Ok "已追加全局长期记忆规则至: $GlobalMemoryPath"
    } else {
        Write-Ok "全局长期记忆规则已存在，跳过重复追加"
    }
}

Write-Step "4/6 编译无黑框原生启动器 AntigravityProxyLauncher.exe"
$csDst = Join-Path $ProxyRoot "AntigravityProxyLauncher.cs"
$exeDst = Join-Path $ProxyRoot "AntigravityProxyLauncher.exe"
Copy-Item (Join-Path $RepoRoot "launcher\AntigravityProxyLauncher.cs") $csDst -Force
& $csc /nologo /optimize+ /target:winexe "/win32icon:$icoPath" "/out:$exeDst" $csDst
if ($LASTEXITCODE -ne 0) { throw "启动器编译失败！" }

if (Test-Path $coreDst) {
    $cfgTest = Start-Process -FilePath $exeDst -ArgumentList "--agy-test-config" -Wait -PassThru -NoNewWindow
    if ($cfgTest.ExitCode -eq 0) {
        Write-Ok "启动器编译成功且内置 Mihomo 多源配置校验通过！"
    } else {
        Write-Warn "配置预检返回码 $($cfgTest.ExitCode)（打开面板后即可扫描代理软件或手动添加节点）"
    }
} else {
    Write-Ok "启动器编译成功（尚未配置 agy-mihomo.exe，可在面板内补充指定）"
}

Write-Step "5/6 备份并更新桌面、开始菜单与任务栏快捷方式"
$desktopDir = [Environment]::GetFolderPath('Desktop')
$sh = New-Object -ComObject WScript.Shell
$shortcuts = @(
    @{ Path = (Join-Path $desktopDir "Antigravity.lnk"); Bak = "$BackupDir\Desktop_Antigravity.lnk" },
    @{ Path = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Antigravity.lnk"; Bak = "$BackupDir\StartMenu_Antigravity.lnk" }
)
if ($desktopDir -ne "$env:USERPROFILE\Desktop") {
    $shortcuts += @{ Path = "$env:USERPROFILE\Desktop\Antigravity.lnk"; Bak = "$BackupDir\DesktopLegacy_Antigravity.lnk" }
}
$taskbarDir = "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
if (Test-Path $taskbarDir) {
    Get-ChildItem -Path $taskbarDir -Filter "*.lnk" -ErrorAction SilentlyContinue | ForEach-Object {
        $probe = $sh.CreateShortcut($_.FullName)
        if (($probe.TargetPath -match 'Antigravity\.exe$') -or ($_.Name -match 'Antigravity')) {
            $shortcuts += @{ Path = $_.FullName; Bak = "$BackupDir\TaskBar_$($_.Name)" }
        }
    }
}
foreach ($item in $shortcuts) {
    if (Test-Path $item.Path) {
        if (-not (Test-Path $item.Bak)) {
            Copy-Item $item.Path $item.Bak -Force
        }
        $sc = $sh.CreateShortcut($item.Path)
        $sc.TargetPath = $exeDst
        $sc.Arguments = ""
        $sc.WorkingDirectory = $detectedAgyDir
        $sc.IconLocation = "$detectedAgyExe,0"
        $sc.Description = "Antigravity (内置多源合规代理)"
        $sc.Save()
        Write-Ok "已更新快捷方式: $($item.Path)"
    }
}

Write-Step "6/6 注入主进程自举引导（可选，支持直接双击 Antigravity.exe）"
$asarPath = Join-Path $detectedAgyDir "resources\app.asar"
$asarBak = Join-Path $BackupDir "app.asar.before_proxy"
if (-not $SkipAsarPatch -and (Test-Path $asarPath)) {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if ($nodeCmd) {
        if (Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue) {
            Write-Warn "检测到 Antigravity 正在运行！安装后请先【完全退出】Antigravity 并重新打开，内置代理与控制面板才会生效。"
        }
        try {
            & node (Join-Path $RepoRoot "scripts\patch-asar.mjs") --patch --asar $asarPath --backup $asarBak --exe $detectedAgyExe
        } catch {
            Write-Warn "app.asar 补丁跳过（不影响通过桌面/开始菜单快捷方式启动）: $($_.Exception.Message)"
        }
    } else {
        Write-Warn "本机未检测到 Node.js，已跳过 app.asar 补丁（通过桌面/开始菜单快捷方式启动完全正常）"
    }
}

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  安装完成！请关闭当前 Antigravity 后重新打开即可体验。" -ForegroundColor Green
Write-Host "  在右侧栏 '+' 菜单或左侧栏中打开「代理控制面板」：" -ForegroundColor Green
Write-Host "  · 支持一键扫描 Clash 全家桶 / v2rayN / NekoBox / Hiddify" -ForegroundColor Green
Write-Host "  · 支持手动粘贴链接 / 表单录入 / 远程订阅 / 挂接本地端口" -ForegroundColor Green
Write-Host "  · 支持 顶栏双视图 / 毛玻璃抽屉 / 左侧图标栏 一键切换布局" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
