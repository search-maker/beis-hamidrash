@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js 22 LTS or newer from https://nodejs.org and run this file again.
 pause
 exit /b 1
)
call npm ci
if errorlevel 1 goto done
call npm run deploy -- --yes
:done
pause
