@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Please install Node.js 24 or newer from https://nodejs.org and run this again. & pause & exit /b 1)
if not exist node_modules call npm ci || (pause & exit /b 1)
call npm run build || (pause & exit /b 1)
start "" http://localhost:4173
node server/index.ts
pause
