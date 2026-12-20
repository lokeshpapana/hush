@echo off
REM Hush Sidecar Runner (Transformers Edition)
REM Uses SmolLM2 360M Instruct directly from HuggingFace - auto-downloads on first run
REM No fine-tuning or ONNX conversion needed!

echo ============================================================
echo   HUSH SIDECAR ENGINE  (Transformers Edition)
echo   Model: SmolLM2 360M Instruct
echo   On-Device AI · Zero Cloud
echo ============================================================
echo.

REM Check Python
python --version 2>nul || (
    echo ERROR: Python not found in PATH
    echo Install from: https://python.org/downloads
    pause
    exit /b 1
)

REM Check/install dependencies
echo [1/3] Checking dependencies...
pip show torch transformers websockets accelerate >nul 2>&1
if %errorlevel% neq 0 (
    echo Installing dependencies (first run only, ~2GB download)...
    pip install torch transformers accelerate websockets --quiet
    if %errorlevel% neq 0 (
        echo ERROR: Failed to install dependencies
        pause
        exit /b 1
    )
)

echo [2/3] Starting Hush Engine on ws://127.0.0.1:9137
echo        (First run downloads ~700MB model from HuggingFace)
echo.

REM Run the transformers version
py -3.11 sidecar\main_transformers.py 2>&1 || py sidecar\main_transformers.py 2>&1

echo.
echo [Hush Engine] Shutting down.
pause
