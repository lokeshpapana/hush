# 🥷 Hush Lite — On-Device AI Assistant

> **Your screen's best-kept secret.** Action-first browser tasks; offline by default, optional approved shared-provider generation.

Hush Lite is a privacy-first browser assistant for reviewed form edits, draft replies, page artifacts, summaries and explanations. Offline Tasks use cached SmolLM2 weights; optional shared-provider Tasks use an explicitly approved existing AutoML provider without loading local weights. The legacy Suggestions engine remains separate.

## Current development prototype (31 December 2026)

The current source is the compact action-first Hush command bar. See the [design notes](HUSH_DESIGN_REVIEW_20261231.md). Clear eligible typed commands act immediately; a genuinely missing field or value can trigger up to two clarification questions. Results are shown only when needed, and successful field changes offer Undo. Hush never clicks Submit or Send, bypasses protected pages, automatically enables audio, or uses paid fallback. Websites may independently autosave field edits.

To review this version on an actual Chromium browser:

```sh
cd extension
npm ci
npm run build:current
```

In Chrome or Edge, load the unpacked `extension/dist-design-ordinary-review` directory and activate Hush from the toolbar on an ordinary HTTP(S) page. This is the **experimental ordinary-page development build**, not a store release. Its protected-page check refuses password/payment/verification controls, unverified frames and browser-internal pages. Text actions need no model. Click-to-speak uses the separately managed local Groq Turbo connection only after verified free-tier setup and microphone permission; it stages an editable transcript for Send. No credentials are shipped. A hosted UI preview is intentionally limited to a practice fixture and cannot control other tabs or the microphone.

The previous fixture-only design and microphone-free text candidate remain reproducible with `npm run build:design-review` and `npm run build:text-review`. Existing 1.0 Full/Lite and store commands are preserved below. The current branch is source, not a claim of release approval: ordinary-site, native microphone and real-user acceptance remain outstanding. Do not tag or publish a store release until they pass.

For the current automated checks, build both fixture editions (the test suite checks their bundles) and run `npm run test:current`. Run `npm run test:tasks` and the Full/Lite build tests for compatibility.

## 1.1 Store-next review candidate (not published)

The 1.1 review edition recommends an optional paired local speech model
companion. Typed fill, scroll/guide and export tasks still use deterministic
browser logic without a model, API key, account or purchase. The extension
does not bundle model weights or a Python runtime. Follow the [local speech
companion setup](speech-companion/README.md) to install the model and launch
it on this computer, pinned to the actual extension ID. Use the current
pairing code only in the visible Hush setup panel, grant the optional
localhost permission if requested, then start listening explicitly. Stop
or Silent discards unfinished speech. Audio stays on this computer; no
recordings are persisted. The paired model's verified engine name is shown.
Legacy browser-local speech is an explicitly selected alternate, never an
automatic fallback. Genuine partial transcripts are displayed only if the
installed model supplies them; the current Whisper Base path provides
confirmed final utterances. No claim of live streaming support before
separate browser/model acceptance.

Run `cd extension && npm run test:tasks && node scripts/test-local-whisper.mjs && node scripts/benchmark-normal-task-planner.mjs` for synthetic tests
and a deterministic planner microbenchmark (not end-to-end UI latency).
See [candidate privacy notice](store-assets/PRIVACY_1_1.md) and [listing
draft](store-assets/EDGE_LISTING_1_1.md). Version 1.0 remains unchanged.

## Action-first prototype (Full and Lite)

The extension now opens in **Tasks** mode. Give one request and get a reviewed page edit or an actual file download, not just a chat answer. The original **Suggestions** mode is still available.

### Start on this PC

1. Build (if there are no current outputs): from `extension`, run `npm ci` then `npm run build:lite` (or `npm run build` for Full).
2. Open `chrome://extensions` or `edge://extensions`, turn on Developer mode, and select **Load unpacked**. Choose **extension/dist-lite** (or **extension/dist** for Full).
3. Open an ordinary webpage and click Hush or invoke Ctrl+Shift+H. Text edits and file exports work without an engine. For AI summaries, explanations and drafts, return to the project root (`cd ..` if in extension), run `.\run_actions.bat` first and wait for **Hush Action Engine READY**.

The Action Engine uses the already cached SmolLM2-360M-Instruct local model by default. It binds only to `127.0.0.1:9138` and loads cached weights with offline mode enforced. To use the already cached smaller model instead, run `.\run_actions.bat --model lite`. On a new machine, install the action-engine dependencies explicitly (`py -3.11 -m pip install -r sidecar/requirements-action.txt`) and cache the chosen model before launching; this PC already has both models cached. If the model is missing, the engine stops rather than silently downloading or falling back to cloud. The separate legacy Suggestions engine stays on port 9137.

### Lightweight shared-provider mode (optional)

Use the same already-configured AutoML provider without copying its keys, storing them in the extension, or loading Torch/model weights. From the Hush project root on the Windows PC:

```powershell
.\run_actions.bat --shared-provider auto --check
.\run_actions.bat --shared-provider auto --extension-id YOUR_UNPACKED_EXTENSION_ID
```

The first command checks existing configuration **without contacting the provider**. For the second, copy the Hush extension ID (32 letters) from Chrome/Edge's Extensions page. Shared mode accepts only that exact Chrome/Edge extension origin, not other extensions, ordinary websites or clients with missing Origin. It generates a fresh local pairing code shown in the engine's terminal; enter it only in Hush's approval card. The code stays in popup memory, expires when the engine stops, and is not forwarded to the provider or stored on disk by the extension. Reopening the popup may require re-entering it. This provides an additional check against local clients spoofing the origin. Firefox shared mode remains outside this prototype. Auto selects AutoML's configured `LLM_PROVIDER`; you can also choose `groq`, `cloudflare`, or loopback-only `ollama` explicitly. No provider fallback, retry, or redirection is automatic. Server reads the existing sibling `ml-assistant-automl-project/backend/.env` at runtime (or specify the existing path with `--automl-config`); it retains only allowlisted provider settings and follows matching environment overrides. Missing credentials/configuration fail closed. On a new machine/install, run `py -3.11 -m pip install -r sidecar/requirements-action-shared.txt`; no Torch or Transformers dependency is needed for shared mode.

For every model task, Hush first checks the actual configured provider/model without sending task/page text. A separate approval card asks for the current local pairing code and previews the exact task text and optional bounded visible/selected page text. Choose **Approve task only (no page text)** or **Approve task + page text**. Summary/explanation require page context; use the offline engine if you do not want to share it. Cloudflare/Groq process approved data externally under their own terms and quotas, and there is no guarantee that visible page text is free of personal/confidential data. Local Ollama is restricted to loopback. Never copy cloud keys into Hush or commit them. Provider credentials are sent only to their corresponding fixed official API endpoint; they never appear in extension UI or logs. Deterministic tasks still work with no engine or provider request. To return to offline generation, stop the shared engine and restart `.\run_actions.bat` without arguments.

The provider adapter has dummy-key HTTP mock, real loopback pairing/origin/consent-protocol, mocked browser-side WebSocket, and production Full/Lite build checks verified. Both real packaged Full and Lite shared-provider popups passed the synthetic provider acceptance harness in isolated Windows Edge profiles for the file-output candidate. The final parser-edge-case refinement passed both builds, planner tests and the full Lite browser suite; the PC disconnected during the Full rerun. The private cloud lacks a usable test-browser executable. A live provider request should only be made when you approve the exact task; none was made by these tests. Cloud-hosted workspaces do not receive the PC's provider key automatically. Configure an authorized local secret source on that machine only if needed. No credentials were copied to the cloud checkout. On Linux/private cloud, after separately configuring an authorized local secret source, the corresponding launch is `python -B sidecar/action_engine.py --shared-provider auto --automl-config /path/to/authorized/settings.env --extension-id YOUR_UNPACKED_EXTENSION_ID`.

### Example requests

| Request | Observable result |
|---|---|
| `Fill Feedback with Clear and practical examples` | Shows the exact field and replacement. **Apply reviewed edits** then verifies the actual page field. **Undo last edit** restores it if it has not since changed. |
| `Set Subject to Workshop note; fill Feedback with Great examples` | Preview and verify both exact-value edits together. No model needed. |
| `Export table` | Downloads an actual CSV from the one visible table, or asks you to choose if multiple tables exist. |
| `Save page text` | Downloads selected text (if any) or bounded visible page text. |
| `Summarize this page in one sentence and save it` | Real local LLM generation, then a downloadable text artifact and receipt, with the result visible for accuracy review. |
| `Draft a reply saying I can attend at 3 PM` | Real local draft. Choose a uniquely reviewed text/message field and apply it, or copy/save it. Hush does not click Send. |
| `Draft a reply saying I can attend at 3 PM and save it` | One goal generates and requests an actual text-file download; the draft is also available for review. Optional shared mode still requires exact provider approval first. No field edit or send occurs. |
| `Explain the difference between encoders and decoders and save the answer` | Prepares an explanatory text artifact instead of only a popup reply. |

For generated text, append an explicit output directive such as `and save it`, `then download the answer`, or `as a downloadable text file`. Plain mentions of save/export in the topic do not themselves request a file. The popup previews the exact generation instruction separately from the local file action. You can type `apply`, `undo`, `save`, or `copy` for the current reviewed result. Hush refuses ambiguous targets, sensitive/hidden/read-only fields, stale document/tab edits, and unsupported actions such as sending, submitting, signing in, or buying. Website scripts can still react to text-field modifications or autosave; review before applying on a live site. Outputs are bounded (60 eligible fields, 20 tables, 500 rows per table, visible source up to 6,000 characters; the model source is further token-bounded). Results may be incomplete on dynamic sites, embedded frames, irregular tables, and unfamiliar pages. Model text is a draft/summary requiring accuracy review, not proof of task success. Summary output is deliberately extractive: the local model selects complete source sentences, and an ungrounded draft is replaced by a clearly labeled first-source-sentences fallback rather than a hallucinated claim. A download receipt means the browser was asked to save; check Downloads for the actual file. Popup history/undo is session-only; closing or switching modes may lose the UI receipt.

### Verify the prototype

From the project root on the test PC:

```powershell
cd extension
npm run build:lite
npm run build
npm run test:build
npm run test:tasks
cd ..
py -3.11 -B sidecar/test_action_engine.py
py -3.11 -B sidecar/test_shared_provider.py
py -3.11 -B sidecar/test_shared_provider_protocol.py
py -3.11 -B extension/scripts/test_actions_browser.py --edition both --with-model
# Synthetic shared-provider fixture; no live API or real keys:
py -3.11 -B extension/scripts/test_shared_provider_browser.py --edition both
```

The local-action browser harness (previous offline prototype branch verified on the PC) uses the actual built popups in isolated, temporary Edge profiles, a synthetic localhost page, and a temporary copy granting only that fixture host permission (headless programmatic popup invocation can't emulate the toolbar's real activeTab grant). Production manifests retain their activeTab + scripting permissions with no pregranted hosts; model connectivity is restricted to local WebSocket ports. The harness checks actual DOM changes/readbacks, undo, refusal of unsafe or stale writes, downloads and real offline cached inference, not just text output. With no cached model, omit `--with-model` to run deterministic browser tests. Manual toolbar/hotkey activation and broad real-site compatibility still require acceptance checks.

## ✨ Features

| Feature | Description |
|---------|-------------|
| **Form Filler** | Auto-fills feedback forms, surveys, ratings (3-5 stars) with diplomatic text |
| **Chat Reply** | Reads context, suggests 1-sentence replies |
| **Summarize** | 3-bullet summaries of any article |
| **Explain Code** | Plain English explanation of code on GitHub, StackOverflow, etc. |
| **Hotkey** | `Ctrl+Shift+H` (Win/Linux) / `Cmd+Shift+H` (Mac) |

## 🔒 Privacy

| Claim | Proof |
|-------|-------|
| **Offline Tasks: no cloud model traffic** | Cached local model; listener bound to `127.0.0.1:9138`; no silent downloads. |
| **Offline Tasks model runs on-device** | Transformers CPU inference. Shared provider mode instead uses the approved destination. |
| **Tasks telemetry** | No analytics/account or task-text logging in the prototype. External approved providers have their own terms. |
| **Tasks session data** | Popup-local task history and review state; explicit file downloads persist. |
| **Open source** | MIT license — every claim verifiable |

## 🚀 Quick Start

### Option A: Legacy Suggestions local engine (separate from Tasks)

```bash
# 1. Start the local AI engine (downloads ~300MB model on first run)
run_lite.bat

# 2. Install extension
# Chrome/Edge:  chrome://extensions → Developer mode → Load unpacked → select extension/dist-lite/
# Firefox:      about:debugging → This Firefox → Load Temporary Add-on → select extension/dist-lite/manifest.json

# 3. Press Ctrl+Shift+H on any page
```

### Option B: Legacy Suggestions Cloud API (existing, not validated by action prototype)

```bash
# Set your API key (OpenAI-compatible)
set HUSH_API_KEY=sk-xxx
set HUSH_API_URL=https://api.openai.com/v1   # or http://localhost:11434/v1 for Ollama

# Start legacy cloud proxy (historical redaction/consent design; not verified here; do not use on private pages until checked)
run_cloud.bat

# Install same extension
```

## 📦 Install Methods

### Chrome / Edge / Brave / Vivaldi
1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**
4. Select `extension/dist-lite/` folder

### Firefox
1. Open `about:debugging`
2. Click **This Firefox** → **Load Temporary Add-on**
3. Select `extension/dist-lite/manifest.json`
4. *For permanent install: Submit `hush-lite-firefox-v1.0.0.zip` to addons.mozilla.org*

### From Source (Build Yourself)
```bash
cd extension
npm ci
npm run build:lite
# Output: extension/dist-lite/
npm run build
# Output: extension/dist/ (full edition)
npm run test:build
```

## 🏗 Architecture

Tasks: extension command/preview → deterministic active-tab action, or loopback Action Engine (port 9138) → offline local model or per-task-approved shared provider. Model text never directly executes browser tools. The diagram below is the separate legacy Suggestions path (port 9137).

```
┌─────────────────┐     WebSocket      ┌──────────────────┐
│  Browser Ext    │ ◄────────────────► │  Sidecar Engine  │
│  (React/TS)     │   ws://127.0.0.1   │  (Python)        │
│                 │     :9137          │                  │
│ • DOM extract   │                    │ • SmolLM2-135M   │
│ • Form auto-fill│                    │ • ONNX / HF      │
│ • Popup UI      │                    │ • ~200MB RAM     │
└─────────────────┘                    └──────────────────┘
```

## 🛠 Tech Stack

| Layer | Technology |
|-------|------------|
| Extension | TypeScript, React 18, Tailwind, Vite, Manifest V3 |
| Sidecar (Local) | Python, Transformers, ONNX Runtime, WebSockets |
| Sidecar (Cloud) | Python, httpx, WebSockets, OpenAI-compatible API |
| Model | SmolLM2-135M-Instruct (HuggingFaceTB) |
| Build | PyInstaller (sidecar), Vite + CRXJS (extension) |

## 📁 Project Structure

```
hush/
├── extension/              # Chrome/Firefox Extension (Manifest V3)
│   ├── src/
│   │   ├── background.ts          # WebSocket bridge
│   │   ├── content-script.ts      # DOM extraction
│   │   └── popup/                 # React UI
│   ├── manifest.json              # Chrome manifest
│   └── dist-lite/                 # Built extension (load this)
├── sidecar/                # Python inference engine
│   ├── lite.py               # Local: SmolLM2-135M via Transformers
│   ├── action_engine.py      # Tasks: offline or approved shared-provider generation
│   ├── shared_provider.py    # Reuse allowlisted AutoML settings on server only
│   ├── cloud.py              # Legacy cloud design; redaction/consent not verified
│   └── requirements.txt
├── finetune/               # One-time LoRA training (optional)
├── run_actions.bat         # Start Tasks engine (Windows)
├── run_lite.bat            # Start legacy Suggestions engine (Windows)
├── run_cloud.bat           # Start cloud proxy (Windows)
├── hush-lite-firefox-v1.0.0.zip  # Firefox AMO package
└── LICENSE                 # MIT
```

## 🔧 Development

```bash
# Extension dev server (hot reload)
cd extension && npm run dev

# Build extension
cd extension && npm run build

# Run local engine (Python 3.11+)
cd sidecar && pip install -r requirements.txt && python lite.py

# Run cloud proxy
cd sidecar && pip install -r requirements.txt && python cloud.py
```

## 📋 Firefox AMO Submission

**File to upload:** `hush-lite-firefox-v1.0.0.zip`

**AMO Listing Details:**
- **Name:** Hush Lite — On-Device AI Assistant
- **Category:** Productivity
- **Description:** See README.md
- **Privacy Policy:** [Link to PRIVACY.md or GitHub page]
- **Source Code:** [Your GitHub repo URL]
- **Permissions Justification:** See `PERMISSIONS.md`

## 📄 License

MIT — see [LICENSE](LICENSE)

## 🙏 Acknowledgments

- [SmolLM2](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct) by HuggingFaceTB
- [ONNX Runtime](https://onnxruntime.ai/) by Microsoft
- Built for privacy-first AI enthusiasts