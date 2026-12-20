@echo off
REM Hush remote mode using Google's OpenAI-compatible Gemini endpoint.

if "%GEMINI_API_KEY%"=="" (
  echo ERROR: GEMINI_API_KEY is not set.
  echo Set it with: set GEMINI_API_KEY=your-key
  pause
  exit /b 1
)
if "%HUSH_ACCESS_TOKEN%"=="" (
  echo ERROR: HUSH_ACCESS_TOKEN is not set.
  pause
  exit /b 1
)

set HUSH_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
set OPENAI_API_KEY=%GEMINI_API_KEY%
if "%HUSH_MODEL%"=="" set HUSH_MODEL=gemini-2.0-flash
if "%HUSH_REQUIRE_CONSENT%"=="" set HUSH_REQUIRE_CONSENT=1

echo Starting Hush with Gemini: %HUSH_MODEL%
py -3.11 sidecar\cloud.py 2>&1 || py sidecar\cloud.py 2>&1
