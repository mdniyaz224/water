# One-click launcher for AquaFlow SaaS (Backend API + React Native Expo)
param(
  [switch]$Tunnel
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$mobileDir = Join-Path $root "apps\mobile"

Write-Host "Starting AquaFlow Backend API (http://0.0.0.0:4000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; npm run api:dev"

Start-Sleep -Seconds 2

Set-Location $mobileDir
if ($Tunnel) {
  Write-Host "Starting Expo in TUNNEL mode (bypasses Wi-Fi firewall)..." -ForegroundColor Green
  npm run start:tunnel
} else {
  Write-Host "Starting Expo in LAN mode from $mobileDir (use '.\start-app.ps1 -Tunnel' if Android fails to download update)..." -ForegroundColor Green
  npm run start
}
