@echo off
cd /d "%~dp0"
echo Starting Hush Action Engine (offline default; shared provider optional)...
py -3.11 -B sidecar\action_engine.py %*
echo Hush Action Engine stopped.
pause
