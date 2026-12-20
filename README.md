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
| **Zero network calls** | WebSocket bound to `127.0.0.1:9137` only |
| **Model runs on-device** | ONNX Runtime / Transformers, CPU inference |
| **No telemetry** | No analytics, no crash reporting, no account |
| **Nothing stored** | Session-only, forgets on tab close |
| **Open source** | MIT license — every claim verifiable |

## 🚀 Quick Start

### Option A: Local AI (Maximum Privacy)

```bash
# 1. Start the local AI engine (downloads ~300MB model on first run)
run_lite.bat

# 2. Install extension
# Chrome/Edge:  chrome://extensions → Developer mode → Load unpacked → select extension/dist-lite/
# Firefox:      about:debugging → This Firefox → Load Temporary Add-on → select extension/dist-lite/manifest.json

# 3. Press Ctrl+Shift+H on any page
```

### Option B: Cloud API (With Protections)

```bash
# Set your API key (OpenAI-compatible)
set HUSH_API_KEY=sk-xxx
set HUSH_API_URL=https://api.openai.com/v1   # or http://localhost:11434/v1 for Ollama

# Start cloud proxy (PII redaction + consent required)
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
npm install
npm run build
# Output: extension/dist/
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
│   │   ├── background.ts          # WebSocket bridge
│   │   ├── content-script.ts      # DOM extraction
│   │   └── popup/                 # React UI
│   ├── manifest.json              # Chrome manifest
│   └── dist-lite/                 # Built extension (load this)
├── sidecar/                # Python inference engine
│   ├── lite.py               # Local: SmolLM2-135M via Transformers
│   ├── cloud.py              # Cloud: OpenAI-compatible API + PII redaction
│   └── requirements.txt
├── finetune/               # One-time LoRA training (optional)
├── run_lite.bat            # Start local engine (Windows)
├── run_cloud.bat           # Start cloud proxy (Windows)
├── hush-lite-firefox-v1.0.0.zip  # Firefox AMO package
└── LICENSE                 # MIT
```

## Remote mode with Cloudflare

See [cloudflare/README.md](cloudflare/README.md) for a guarded Cloudflare Tunnel setup. Remote mode requires consent, authentication, rate limits, and user review before website changes.

## Capabilities and limitations

See [CAPABILITIES_AND_LIMITATIONS.md](CAPABILITIES_AND_LIMITATIONS.md) for supported modes, privacy behavior, and known limitations.

## 🔧 Development

```bash
# Extension dev server (hot reload)
cd extension && npm run dev

# Build extension
cd extension && npm run build

# Run local engine (Python 3.11+)
cd sidecar && pip install -r requirements.txt && python lite.py

# Run full local engine (downloads SmolLM2 360M on first run)
python sidecar/main_transformers.py

# Run cloud proxy
cd sidecar && pip install aiohttp websockets && python cloud.py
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
