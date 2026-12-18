@echo off
setlocal
cd /d "%~dp0"
set "NODE_BIN=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE_BIN%" set "NODE_BIN=node"
if not defined PORT set "PORT=3210"
"%NODE_BIN%" -e "fetch('http://localhost:%PORT%/',{signal:AbortSignal.timeout(1200)}).then(r=>r.text()).then(t=>process.exit(t.includes('/friends.webp')?0:1)).catch(()=>process.exit(1))" >nul 2>&1
if not errorlevel 1 (
  start "" "http://localhost:%PORT%/"
  exit /b 0
)
if not exist "node_modules\qrcode-generator\package.json" (
  echo Please run npm install in this folder first.
  pause
  exit /b 1
)
"%NODE_BIN%" server.js --open
if errorlevel 1 pause
