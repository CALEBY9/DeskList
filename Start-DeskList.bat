@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo [DeskList] Checking Node.js toolchain...
where node >nul 2>nul
if errorlevel 1 (
  echo [Error] Node.js 18+ not found. Please install Node.js from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\electron" (
  echo [DeskList] Installing dependencies on first run...
  if "%ELECTRON_MIRROR%"=="" set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
  if "%ELECTRON_BUILDER_BINARIES_MIRROR%"=="" set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
  call npm install
  if errorlevel 1 (
    echo [Error] npm install failed.
    pause
    exit /b 1
  )
)

echo [DeskList] Starting DeskList...
call npm start
endlocal
