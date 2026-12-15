@echo off
REM Hush Lite - Ultra-light on-device AI
REM Model: SmolLM2-135M-Instruct (~300MB download, ~200MB RAM)

echo ============================================================
echo   HUSH LOCAL  ·  SmolLM2-135M  ·  ~200MB RAM
echo   100%% Local  ·  Zero Network  ·  No Persistence
echo ============================================================
echo.

set "PYTHON=py -3.11"
%PYTHON% --version >nul 2>&1
if errorlevel 1 set "PYTHON=py"
%PYTHON% --version >nul 2>&1 || (
    echo ERROR: Python not found. Install from python.org
    pause & exit /b 1
)

echo [1/3] Checking dependencies...
%PYTHON% -m pip show torch transformers websockets accelerate >nul 2>&1
if %errorlevel% neq 0 (
    echo Installing deps (first run only, ~1.5GB)...
    %PYTHON% -m pip install torch transformers websockets accelerate --quiet
    if %errorlevel% neq 0 (
        echo ERROR: Failed to install dependencies
        pause & exit /b 1
    )
)

echo [2/3] Starting Hush Local on ws://127.0.0.1:9137
echo        (First run downloads ~300MB model from HuggingFace)
echo.

%PYTHON% sidecar\lite.py 2>&1

echo.
echo [Hush Local] Stopped.
pause