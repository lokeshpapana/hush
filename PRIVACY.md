# Privacy Policy — Hush Lite

> **Development-branch Tasks privacy notice (28 December 2026).** The new Tasks panel defaults to offline processing or deterministic actions on the active tab. Its offline engine uses loopback port 9138 and cached weights without a silent model download. The opt-in shared-provider engine uses the user's existing AutoML provider configuration locally; Hush does not copy API keys to the browser, another computer, source control, or logs. Shared generation is bound to the intended Chrome/Edge extension origin and requires a fresh per-engine pairing code (held only in popup memory, not sent to the provider). Before each shared-provider generation, the popup identifies the actual provider/model and asks for approval of the exact task text and optional bounded page text. Groq/Cloudflare process approved data externally and have their own handling and retention terms; visible text is **not guaranteed to be redacted**. Local Ollama is restricted to loopback. Hush does not automatically submit or send reviewed field edits, although a website can react to or autosave them. Explicit file downloads persist. This prototype notice is not a verified release privacy certification. The original v1.0 Suggestions-mode policy and historical cloud design below are retained for reference; their redaction, consent, and network claims have not been validated by this Tasks prototype. Do not use legacy cloud Suggestions on confidential pages until those paths are separately verified.

**Last Updated:** July 2026  
**Version:** 1.0.0  
**Contact:** [GitHub Issues](https://github.com/yourusername/hush/issues)

---

## Summary

**Hush Lite collects zero personal data. Zero analytics. Zero tracking. Zero cloud by default.**

---

## Data We Collect

| Data Type | Collected? | Details |
|-----------|------------|---------|
| Personal info (name, email, etc.) | **No** | Never |
| Browsing history | **No** | Never |
| Form inputs | **No** | Processed locally, never stored |
| Chat messages | **No** | Processed locally, never stored |
| Page content | **No** | Processed locally, never stored |
| Usage analytics | **No** | No telemetry of any kind |
| Crash reports | **No** | No crash reporting |
| Device identifiers | **No** | No fingerprinting |

---

## How It Works

### Local Mode (Default, Recommended)
1. You press `Ctrl+Shift+H`
2. Extension extracts page DOM (text, forms, chat)
3. Sends to **local sidecar** via `ws://127.0.0.1:9137`
4. Sidecar runs **SmolLM2-135M** on your CPU
5. Returns suggestions → displayed in popup
6. **Nothing leaves your machine.** Ever.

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
3. **You must click "Allow This Session"** in extension popup
4. Minimal context sent to your configured API endpoint
5. Response displayed → **sidecar forgets immediately**

---

## Network Requests

| Mode | Destination | Protocol | Data |
|------|-------------|----------|------|
| Local | `127.0.0.1:9137` | WebSocket | Page context (JSON) |
| Cloud | Your `HUSH_API_URL` | HTTPS | Redacted context only |

**No other network requests.** Extension CSP blocks all external connections.

---

## Data Retention

| Data | Retention |
|------|-----------|
| Page context | **Session only** — deleted on tab close |
| Model weights | **Cached locally** — ~300MB in HF cache |
| API keys | **Never stored** — only in env vars |
| Consent | **Per session** — reset on browser restart |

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

**None.** No Google Analytics, no Sentry, no Mixpanel, no CDN, no fonts, no external scripts.

---

## Changes

Changes posted to GitHub releases. No automatic updates without your action (Firefox) or explicit Chrome Web Store update.

---

## Contact

GitHub Issues: https://github.com/yourusername/hush/issues  
Email: [your-email]