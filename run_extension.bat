@echo off
REM Hush Extension Dev Server
REM Run this in one terminal, run_engine.bat in another

cd /d "%~dp0extension"

echo [Hush] Building extension...
npm run build 2>nul
if errorlevel 1 (
    echo [Hush] Build failed, trying dev mode...
)

echo [Hush] Starting dev server...
echo [Hush] Load unpacked: %~dp0extension\dist
echo [Hush] Hotkey: Ctrl+Shift+H
echo.

npm run dev