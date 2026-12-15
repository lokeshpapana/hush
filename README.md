# 🥷 Hush Lite — On-Device AI Assistant

> **Your screen's best-kept secret.** Ultra-light, 100% local, zero cloud.

Hush Lite is a privacy-first AI browser extension that helps you fill forms, reply to chats, summarize articles, and explain code — all running locally on your device using SmolLM2-135M (~200MB RAM, ~300MB download).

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
| **Page data stays local in Local mode** | WebSocket bound to `127.0.0.1:9137` only; the model downloads from Hugging Face on first run |
| **Model runs on-device** | ONNX Runtime / Transformers, CPU inference |
| **No telemetry** | No analytics, no crash reporting, no account |
| **Nothing stored** | Session-only, forgets on tab close |
| **Open source** | MIT license — every claim verifiable |

## 🚀 Quick Start

### Option A: Local AI (Maximum Privacy)

```bash
# 1. Build the Lite extension
cd extension
npm ci
npm run build:lite

# 2. Load extension/dist-lite/ in Chrome/Edge, or extension/dist-firefox/ in Firefox
# Chrome/Edge: chrome://extensions → Developer mode → Load unpacked
# Firefox:     about:debugging → This Firefox → Load Temporary Add-on → select manifest.json

# 3. In a separate terminal, start the local engine (installs dependencies; first inference downloads and loads the model)
run_lite.bat

# 4. Press Ctrl+Shift+H on any page
```

### Option B: Cloud API (With Protections)

```bash
# Set your API key (OpenAI-compatible); page content is sent only after consent
set HUSH_API_KEY=sk-xxx
set HUSH_API_URL=https://api.openai.com/v1   # or http://localhost:11434/v1 for Ollama

# Start cloud proxy in a separate terminal (PII redaction + consent required)
run_cloud.bat

# Install the same Lite extension; the cloud sidecar will ask before sending page content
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
3. Build the Firefox package with `cd extension && npm ci && npm run build:firefox`
4. Select `extension/dist-firefox/manifest.json`
5. For a tagged release, download the `hush-firefox-<version>.zip` asset and submit it to addons.mozilla.org for permanent installation.

### From Source (Build Yourself)
```bash
cd extension
npm ci
npm run build:lite       # Chrome/Edge Lite build: extension/dist-lite/
npm run build:firefox    # Firefox Lite build: extension/dist-firefox/
npm run build            # Full Chrome/Edge build: extension/dist/
```

## 🏗 Architecture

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
│   │   ├── background.ts          # Full Chrome WebSocket bridge
│   │   ├── background.lite.ts     # Lite Chrome/Firefox bridge and consent
│   │   ├── content-script.ts      # DOM extraction
│   │   └── popup/                 # React UI
│   ├── manifest*.json             # Full, Lite, and Firefox manifests
│   └── dist*/                     # Generated extension builds
├── sidecar/                # Python inference engine
│   ├── lite.py               # Local: SmolLM2-135M via Transformers
│   ├── cloud.py              # Cloud: OpenAI-compatible API + PII redaction
│   └── requirements.txt
├── finetune/               # One-time LoRA training (optional)
├── run_lite.bat            # Start local engine (Windows)
├── run_cloud.bat           # Start cloud proxy (Windows)
└── LICENSE                 # MIT
```

## 🔧 Development

```bash
# Extension dev server (hot reload)
cd extension && npm run dev

# Build extension
cd extension && npm run build

# Run local engine (Python 3.11+; first start downloads the model)
cd sidecar && pip install -r requirements.txt && python lite.py

# Run cloud proxy
set HUSH_API_KEY=sk-xxx
set HUSH_API_URL=https://api.openai.com/v1
cd sidecar && pip install -r requirements.txt && python cloud.py

# Run sidecar regression checks
cd sidecar && python test_prompt_logic.py && python test_cloud.py
```

## 📋 Firefox AMO Submission

**File to upload:** `hush-firefox-<version>.zip` from a GitHub release

**AMO Listing Details:**
- **Name:** Hush Lite — On-Device AI Assistant
- **Category:** Productivity
- **Description:** See README.md
- **Privacy Policy:** [Link to PRIVACY.md or GitHub page]
- **Source Code:** [Your GitHub repo URL]
- **Permissions Justification:** See `PERMISSIONS_JUSTIFICATION.md`

## 📄 License

MIT — see [LICENSE](LICENSE)

## 🙏 Acknowledgments

- [SmolLM2](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct) by HuggingFaceTB
- [ONNX Runtime](https://onnxruntime.ai/) by Microsoft
- Built for privacy-first AI enthusiasts