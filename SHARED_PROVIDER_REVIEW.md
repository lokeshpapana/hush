# Hush optional shared-provider review

28 December 2026. Original local action prototype was verified on the PC in both Full/Lite editions (see ACTION_PROTOTYPE_REVIEW.md). The optional provider mode adds no direct cloud host access to the extension and no automatic fallback.

## What changed

- Start `run_actions.bat --shared-provider auto --extension-id YOUR_UNPACKED_EXTENSION_ID` on the PC to use the existing AutoML provider configuration in the sibling backend .env. Explicit Groq, Cloudflare and local Ollama choices supported. The runtime retains only allowlisted provider values; no keys are copied, printed, sent to the extension, or committed. Existing configuration can be checked without contacting a provider using `run_actions.bat --shared-provider auto --check`.
- Offline mode remains default; deterministic edits and downloads do not require any engine. Shared mode loads no Torch/model weights and uses a loopback Python adapter with a bounded timeout/output/rate cap, fixed official HTTPS destinations or validated loopback Ollama, and no redirects, automatic retries, tools, or fallback.
- Shared mode rejects absent/foreign WebSocket origins and requires the exact supplied Chrome/Edge extension ID plus a fresh, random local pairing code (not an API key, held only in popup memory, never forwarded to provider). Before any shared model task, the popup inspects destination metadata only, previews exact task and optional page text, and requires one-use approval specifying provider/model and scope. Task-only approval uses an empty page context. Summary and explanation of a page require page text; the offline engine is an alternative. A changed provider/model or inactive reviewed tab is rejected. Model output remains a draft or source-grounded artifact, never a directly executed browser command.

## Evidence

- Windows config-only check confirmed AutoML's selected provider is Groq / openai/gpt-oss-120b. No API request was sent. No cloud provider credentials were copied to the cloud workspace.
- Full/Lite TypeScript and Vite builds plus build checks passed on Windows and cloud; 14 planner assertions and mocked browser-side WebSocket transport tests passed. The transport test proves descriptor inspection sends only hello; no approval sends no data; task-only sends empty page context; included scope sends the exact approved text; a new descriptor is rejected before task transmission; offline routing has no shared consent requirement.
- 9 provider unit tests passed on Windows before pairing; 11 passed on cloud including exact extension-ID/pairing validation and credential-echo rejection: allowlisted config, missing/invalid settings fail closed, consent scope, fixed Groq and Cloudflare destinations, local Ollama restriction, response parsing, no redirects/retry/fallback or raw error/key leakage, no tool execution, and lightweight engine without importing Torch/Transformers. All transport calls used dummy credentials and httpx.MockTransport.
- 3 shared loopback protocol tests passed on cloud against the actual Action Engine WebSocket server with mocked provider HTTP transport; per-request approval rejection, exact approved text, extractive summary fallback, local descriptor routing (synthetic local generation), absent/foreign extension and ordinary web-origin rejection, and missing/wrong pairing code rejection before any provider request. 3 local-engine protocol/grounding unit tests passed. Actual offline model generation was verified on the previous local-action branch, not run on this key-free, weight-free cloud machine.
- Shared-provider actual popup acceptance is **pending**: cloud system Chromium wrapper had no browser executable and official Playwright browser package download was denied (HTTP 403). The synthetic browser reproducer `extension/scripts/test_shared_provider_browser.py` is supplied but has not been executed successfully. It uses the real built popups with temporary localhost host grant, mock provider only, and checks cancellation, task-only/page preview scopes, draft insertion/undo, summary download, stale tab and destination changes. Manual real-browser use and a live API response remain unverified. No live provider request was made and no public deployment/subscription was created.

## Private cloud handoff

Source and built extension can be staged in a private cloud workspace without keys. Deterministic tool actions can operate in a compatible extension-loaded browser. Do not claim the cloud provider runs using the PC's existing key: the key was not transferred. Generation requires a separately authorized local provider configuration or an explicitly cached local model on that cloud machine. If a compatible browser is available, run the acceptance reproducer after the builds; no actual provider credentials are needed for it.

```bash
cd extension
npm ci
npm run build:lite
npm run build
npm run test:build
npm run test:tasks
cd ..
python -B sidecar/test_action_engine.py
python -B sidecar/test_shared_provider.py
python -B sidecar/test_shared_provider_protocol.py
# Pending real-popup acceptance (requires installed test Chromium):
python -B extension/scripts/test_shared_provider_browser.py --edition both
```
