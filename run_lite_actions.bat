@echo off
cd /d "%~dp0"
echo Hush Lite page actions do not need this engine or model weights.
echo Optional generation uses your existing AutoML provider configuration.
echo External provider quota and charges may apply; approve each task explicitly.
echo To use private cached SmolLM2 instead: run_actions.bat --model lite
py -3.11 -B sidecar\action_engine.py --shared-provider auto %*
pause
