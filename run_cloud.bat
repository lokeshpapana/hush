@echo off
REM Hush Cloud — Privacy-hardened cloud proxy
REM Requires: HUSH_API_KEY, optionally HUSH_API_URL, HUSH_MODEL
REM Install: pip install aiohttp websockets

echo =========================================
echo   HUSH CLOUD - Privacy-Hardened Proxy
echo   PII Redaction  |  Consent Required  |  Minimal Data
echo =========================================
echo.

REM Check Python
py -3.11 --version 2>nul || py --version 2>nul || (
    echo ERROR: Python 3.11+ required
    pause & exit /b 1
)

REM Check API key
if "%HUSH_API_KEY%"=="" (
    echo WARNING: HUSH_API_KEY not set
    echo Set it: set HUSH_API_KEY=sk-xxx
    echo Or edit cloud.py to hardcode (not recommended)
    echo.
    set /p HUSH_API_KEY="Enter API Key: "
    if "%HUSH_API_KEY%"=="" echo No key provided & pause & exit /b 1
)

REM Optional config
if "%HUSH_API_URL%"=="" set HUSH_API_URL=https://api.openai.com/v1
if "%HUSH_MODEL%"=="" set HUSH_MODEL=gpt-4o

echo [1/2] Installing dependencies...
pip show aiohttp websockets >nul 2>&1 || pip install aiohttp websockets --quiet

echo [2/2] Starting Hush Cloud on ws://127.0.0.1:9137
echo        Model: %HUSH_MODEL%
echo        Endpoint: %HUSH_API_URL%
echo        PII Redaction: ON
echo        Consent Required: ON
echo.

py -3.11 sidecar\cloud.py 2>&1 || py sidecar\cloud.py 2>&1

echo.
echo [Cloud] Stopped.
pause