# Privacy Policy — Hush Lite

**Last Updated:** July 2026  
**Version:** 1.0.0  
**Contact:** [GitHub Issues](https://github.com/lokeshpapana/hush/issues)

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

GitHub Issues: https://github.com/lokeshpapana/hush/issues
Email: [your-email]
