# One-click launcher for AquaFlow SaaS (Backend API + React Native Expo)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting AquaFlow Backend API (http://0.0.0.0:4000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; npm run api:dev"

Start-Sleep -Seconds 2

Write-Host "Starting React Native Expo Metro Bundler (scan QR in Expo Go)..." -ForegroundColor Green
Set-Location $root
npm run mobile:start
