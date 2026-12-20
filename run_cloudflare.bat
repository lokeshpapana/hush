@echo off
REM Hush remote mode using Cloudflare Workers AI's OpenAI-compatible endpoint.
REM Set CLOUDFLARE_API_TOKEN and HUSH_BASE_URL before running this script.

if "%CLOUDFLARE_API_TOKEN%"=="" (
  echo ERROR: CLOUDFLARE_API_TOKEN is not set.
  pause
  exit /b 1
)
if "%HUSH_BASE_URL%"=="" (
  echo ERROR: HUSH_BASE_URL is not set.
  echo Example: https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1
  pause
  exit /b 1
)
if "%HUSH_ACCESS_TOKEN%"=="" (
  echo ERROR: HUSH_ACCESS_TOKEN is not set.
  pause
  exit /b 1
)
if "%HUSH_MODEL%"=="" set HUSH_MODEL=@cf/meta/llama-3.1-8b-instruct
if "%HUSH_REQUIRE_CONSENT%"=="" set HUSH_REQUIRE_CONSENT=1

echo Starting Hush with Cloudflare Workers AI: %HUSH_MODEL%
py -3.11 sidecar\cloud.py 2>&1 || py sidecar\cloud.py 2>&1
