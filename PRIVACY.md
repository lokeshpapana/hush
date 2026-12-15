# Privacy Policy — Hush Lite

**Last Updated:** July 2026  
**Version:** 1.0.0  
**Contact:** [GitHub Issues](https://github.com/yourusername/hush/issues)

---

## Summary

**Hush Lite collects no analytics or telemetry and processes page content locally by default. Cloud mode is optional and requires explicit consent on each sidecar connection.**

---

## Data We Collect

| Data Type | Collected? | Details |
|-----------|------------|---------|
| Personal info (name, email, etc.) | **No in Local mode** | Cloud mode may transmit content after consent; redaction is best-effort. |
| Browsing history | **No** | Never |
| Form inputs | **No** | Processed locally, never stored |
| Chat messages | **No** | Processed locally, never stored |
| Page content | **No in Local mode** | Processed locally by default and not retained; Cloud mode sends a minimized, redacted request after consent. |
| Usage analytics | **No** | No telemetry of any kind |
| Crash reports | **No** | No crash reporting |
| Device identifiers | **No** | No fingerprinting |

---

## How It Works

### Local Mode (Default, Recommended)
1. On first inference, the local model is downloaded from Hugging Face and loaded. This download does not include page content.
2. You press `Ctrl+Shift+H`
3. Extension extracts page DOM (text, forms, chat)
4. Sends to **local sidecar** via `ws://127.0.0.1:9137`
5. Sidecar runs **SmolLM2-135M** on your CPU
6. Returns suggestions → displayed in popup
7. Page content is not sent to a remote service in Local mode.

### Cloud Mode (Optional, Opt-In)
1. You set `HUSH_API_KEY` and start `run_cloud.bat`
2. **Before sending**, sidecar redacts PII locally:
   - Emails → `[EMAIL]`
   - Phones → `[PHONE]`
   - SSNs → `[SSN]`
   - Credit cards → `[CARD]`
   - Addresses → `[ADDRESS]`
   - DOBs → `[DOB]`
   - IDs → `[ID]`
3. **You must click "Allow This Connection"** in extension popup
4. Only after consent, minimized context with locally redacted common PII is sent to your configured API endpoint. Redaction is best-effort and cannot guarantee that all sensitive information is removed.
5. Response displayed → **sidecar forgets immediately**

---

## Network Requests

| Mode | Destination | Protocol | Data |
|------|-------------|----------|------|
| Local | `127.0.0.1:9137` | WebSocket | Page context (JSON) |
| Model download | Hugging Face | HTTPS | Model and tokenizer files; no page context |
| Cloud | Your `HUSH_API_URL` | HTTPS | Minimized context with best-effort redaction, after consent |

The extension connects only to its local sidecar. The local model downloads from Hugging Face on first run; optional Cloud mode sends requests from the sidecar to the configured API. No analytics or telemetry are sent.

---

## Data Retention

| Data | Retention |
|------|-----------|
| Page context | **Session only** — deleted on tab close |
| Model weights | **Cached locally** — ~300MB in HF cache |
| API keys | **Never stored** — only in env vars |
| Consent | **Per WebSocket connection** — a new extension connection requires consent again |

---

## Your Rights

Since we collect nothing, there's nothing to:
- Access
- Delete
- Export
- Rectify
- Restrict
- Port
- Object to

---

## Third Parties

Hugging Face serves the model files downloaded on first run. If you opt into Cloud mode, your configured API provider receives the minimized request. There are no analytics, crash-reporting, CDN, font, or tracking services.

---

## Changes

Changes posted to GitHub releases. No automatic updates without your action (Firefox) or explicit Chrome Web Store update.

---

## Contact

GitHub Issues: https://github.com/yourusername/hush/issues  
Email: [your-email]