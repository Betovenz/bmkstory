@echo off
chcp 65001 >nul
setlocal
title BMKODE STORY - App Window
cd /d "%~dp0"

where node.exe >nul 2>&1
if errorlevel 1 (
  echo [BMKODE STORY] ไม่พบ Node.js — ติดตั้ง Node.js 20+ แล้วลองใหม่
  pause
  exit /b 1
)

echo [BMKODE STORY] เปิดเป็นหน้าต่างแอป (bridge + หน้าต่าง Chrome แบบไม่มีแถบ URL)...
echo [BMKODE STORY] โปรเจกต์: %CD%
echo.

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-app.ps1"

echo.
echo [BMKODE STORY] ปิดหน้าต่างแอปแล้ว — bridge ที่เปิดโดยสคริปต์นี้ถูกปิดด้วย
pause
endlocal
