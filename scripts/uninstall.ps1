<#
.SYNOPSIS
    Antigravity 内置合规代理 & 实时测速控制面板 一键卸载还原脚本 (Windows)
#>
$ErrorActionPreference = "Continue"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ProxyRoot = Join-Path $env:USERPROFILE ".gemini\antigravity\proxy"
$BackupDir = Join-Path $ProxyRoot "backup"
$PluginDst = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-proxy"

Write-Host "============================================================" -ForegroundColor Yellow
Write-Host "  Antigravity 内置代理 & 控制面板 卸载还原程序" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Yellow

if (Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue) {
    Write-Host "[提示] 检测到 Antigravity 正在运行，请先退出 Antigravity 以确保完整还原 app.asar！" -ForegroundColor Yellow
    Read-Host "关闭 Antigravity 后按回车继续"
}

Write-Host "`n==> 1/4 停止内置代理进程..." -ForegroundColor Cyan
Get-Process | Where-Object { $_.Name -like "AntigravityProxyLauncher*" -or $_.Name -eq "agy-mihomo" } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 400

Write-Host "==> 2/4 恢复原始快捷方式..." -ForegroundColor Cyan
$desktopDir = [Environment]::GetFolderPath('Desktop')
if (Test-Path "$BackupDir\Desktop_Antigravity.lnk") {
    Copy-Item "$BackupDir\Desktop_Antigravity.lnk" (Join-Path $desktopDir "Antigravity.lnk") -Force
    Write-Host "  [OK] 已恢复桌面快捷方式" -ForegroundColor Green
}
if (Test-Path "$BackupDir\DesktopLegacy_Antigravity.lnk") {
    Copy-Item "$BackupDir\DesktopLegacy_Antigravity.lnk" "$env:USERPROFILE\Desktop\Antigravity.lnk" -Force
}
if (Test-Path "$BackupDir\StartMenu_Antigravity.lnk") {
    Copy-Item "$BackupDir\StartMenu_Antigravity.lnk" "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Antigravity.lnk" -Force
    Write-Host "  [OK] 已恢复开始菜单快捷方式" -ForegroundColor Green
}
$taskbarDir = "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
Get-ChildItem -Path $BackupDir -Filter "TaskBar_*.lnk" -ErrorAction SilentlyContinue | ForEach-Object {
    $origName = $_.Name.Substring("TaskBar_".Length)
    if (Test-Path $taskbarDir) {
        Copy-Item $_.FullName (Join-Path $taskbarDir $origName) -Force
        Write-Host "  [OK] 已恢复任务栏快捷方式: $origName" -ForegroundColor Green
    }
}

Write-Host "==> 3/4 恢复原始 app.asar（如有备份）..." -ForegroundColor Cyan
$asarBak = Join-Path $BackupDir "app.asar.before_proxy"
if (Test-Path $asarBak) {
    $agyExe = ""
    $iniPath = Join-Path $ProxyRoot "proxy-settings.ini"
    if (Test-Path $iniPath) {
        $m = Select-String -Path $iniPath -Pattern '^AntigravityExe=(.+)$' | Select-Object -First 1
        if ($m) { $agyExe = $m.Matches[0].Groups[1].Value.Trim() }
    }
    if ($agyExe -and (Test-Path $agyExe)) {
        $asarPath = Join-Path (Split-Path -Parent $agyExe) "resources\app.asar"
        Copy-Item $asarBak $asarPath -Force
        Write-Host "  [OK] 已恢复原始 app.asar: $asarPath" -ForegroundColor Green
    } else {
        Write-Host "  [WARN] 未定位到 Antigravity 安装目录，原始备份保留在: $asarBak" -ForegroundColor Yellow
    }
}

Write-Host "==> 4/4 移除内置插件与运行目录..." -ForegroundColor Cyan
if (Test-Path $PluginDst) {
    Remove-Item $PluginDst -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "  [OK] 已移除插件目录: $PluginDst" -ForegroundColor Green
}
if (Test-Path $ProxyRoot) {
    Remove-Item $ProxyRoot -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "  [OK] 已清理本地代理目录: $ProxyRoot" -ForegroundColor Green
}

Write-Host "`n卸载与还原完成！Antigravity 已恢复为原版状态。" -ForegroundColor Green
