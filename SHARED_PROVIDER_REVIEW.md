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
- Shared-provider actual popup acceptance was **initially pending**: cloud system Chromium wrapper had no browser executable and official Playwright browser package download was denied (HTTP 403). The synthetic browser reproducer `extension/scripts/test_shared_provider_browser.py` was supplied for later testing. It uses the real built popups with temporary localhost host grant, mock provider only, and checks cancellation, task-only/page preview scopes, draft insertion/undo, summary download, stale tab and destination changes. At that initial checkpoint, manual real-browser use and a live API response remained unverified. No live provider request was made and no public deployment/subscription was created.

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
# Real-popup acceptance (requires installed compatible test browser):
python -B extension/scripts/test_shared_provider_browser.py --edition both
```


## Follow-up: 28 December, evening active-work sprint

The initial cloud-browser limitation remains; no browser download was attempted again. The actual built Full and Lite popups were tested in private, temporary Edge profiles on the already-connected Windows computer, using an isolated repository checkout pinned to `7db40525` plus the file-output candidate patch. After both passed, a final parser-edge-case refinement was added and its 24 assertions, both builds and the full Lite popup suite passed; Windows disconnected during the Full rerun. The original Windows checkout was not edited, and no real provider credentials, sites, or API requests were used. The production manifests retain only activeTab/scripting; localhost host permission was added only to the fixture copies.

- Shared-provider popup acceptance passed in both editions: descriptor inspection and cancellation sent nothing to the mock provider; missing/wrong pairing and unapproved requests refused; exact task-only and source-included prompts transmitted only upon per-task approval; generated draft inserted/read back/undone without submitting; ungrounded summary used labeled source extraction and downloaded the expected actual file; stale-tab and changed-destination guards refused.
- New one-goal action: `Draft a reply saying I can attend at 3 PM and save it` generates a draft and downloads a file after the single provider scope approval, rather than requiring a second prompt or separate Save click. The harness checks the exact approved instruction, no approved page context, one mocked provider request, actual downloaded file contents, untouched message field, and zero form submissions in both editions.
- The planner now distinguishes explicit file-output clauses from mentions of save/export in the requested topic. Drafts, replies, answers, explanations and summaries support explicit output clauses; existing copy/save/review/apply actions remain available. Twenty-four planner assertions cover the behavior. Both Full/Lite builds, asset checks, mock transport, 3 local-engine, 11 shared-provider and 3 loopback protocol tests passed. The earlier offline prototype deterministic browser suite verified the existing form previews, apply/undo, stale guards, CSV/text exports, and Suggestions preservation in both editions. A fresh deterministic rerun and final Full popup rerun remain pending because the Windows PC disconnected.
- This is real packaged-popup evidence against the real loopback engine with mocked external HTTP, not live Groq/Cloudflare/Ollama acceptance. The production toolbar gesture, broad live-web compatibility, cloud-hosted browser execution and a real shared-provider generation remain unverified. A live provider call requires exact approved task scope. No keys were copied or exposed.

Reproduce on Windows with existing Edge:

```powershell
cd extension
npm run test:tasks
npm run build:lite
npm run build
npm run test:build
cd ..
py -3.11 -B extension/scripts/test_shared_provider_browser.py --edition both --browser-channel msedge
py -3.11 -B extension/scripts/test_actions_browser.py --edition both --browser-channel msedge
```
