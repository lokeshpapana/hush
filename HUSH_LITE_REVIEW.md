# Hush Lite: free-first local browser actions

**Start here:** no account, API key, model weights, server, or payment is required for fill/undo, CSV export or text download. Choose Tasks (the default). The optional Suggestions tab is retained for existing users; the supported lightweight review path is Tasks.

## Install the test build locally

1. From the project root: run `cd extension`, `npm ci` if dependencies are not already installed, then `npm run build:lite`. Return to the project root with `cd ..` before running any root-level scripts below.
2. Chrome / Edge / Brave / Vivaldi / Opera desktop: open your browser's extensions page, enable developer mode if available, and load the unpacked `extension/dist-lite` folder. Keep install local; no store publication or purchase needed. The browser may have policies that prevent unpacked installation. Pin Hush Lite. Open a regular webpage, then click its toolbar icon (this grants active-tab access).
3. For Firefox desktop, run `cd extension`, `npm run build:firefox`, then `cd ..` to generate both editions and return to the project root. Open **about:debugging → This Firefox → Load Temporary Add-on**, then select `extension/dist-firefox-lite/manifest.json`. Temporary add-ons disappear on restart; signed distribution and actual Firefox acceptance are release gates. The manifest is a generated Firefox event page target based on [Mozilla's background manifest guidance](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background), not the old checked-in release.
4. Full editions remain available as `dist` and `dist-firefox`. Safari requires conversion and testing with Apple tooling on a Mac, and mobile browser support is separate. Do not treat compatible APIs as a tested browser.

## Three modes, no hidden paid fallback

- **Browser-only:** fill, undo, save text, export tables. All work happens in the browser. No Python or weights.
- **Optional lightweight text generation:** install Python 3.11 plus `pip install -r sidecar/requirements-action-shared.txt` only if needed. It has no Torch/Transformers dependency. Select a provider you already have configured and verify you are within its free quota before using it. Groq is an AI inference provider, not xAI's Grok. Existing Groq/Cloudflare settings are external services and may charge or rate-limit; no guarantee of free quota. Ollama is loopback only and requires an already available local model. No real provider requests were required for this release candidate.
  - Configuration-only check: `.\run_lite_actions.bat --check`; no provider request.
  - For Chromium: `.\run_lite_actions.bat --extension-id YOUR_BROWSER_EXTENSION_ID` with the exact ID of the loaded extension. For Firefox, use the internal UUID from about:debugging as `--extension-id moz-extension://UUID` (no path or trailing slash). One engine binds one browser extension at a time; stop only that engine before switching browsers. Do not share the terminal's temporary pairing code. Enter it only in the Hush task approval form. Carefully review task and optional page text; cancel if quota, cost or privacy is uncertain. No automatic provider fallback.
- **Private offline AI (optional, not required for Lite):** explicitly install/cache model weights only if desired. With existing cached models, `.\run_actions.bat --model lite` uses SmolLM2-135M, `--model full` uses SmolLM2-360M. Installation may consume disk/download bandwidth. The offline engine does not silently download weights or call external providers. No provider subscription required.

## Repeatable review

Launch the synthetic review fixture from the project root: `python scripts/hush_review_fixture.py`. Open the printed loopback URL, not private pages. Stop with Ctrl+C when finished.

| Test | Command | Expected |
| --- | --- | --- |
| Form | Fill Feedback with Clear and practical examples | Exact preview, applies only on approval; Undo restores Previous, no Submit click |
| Two fields | Fill Feedback with Reviewed; set Subject to Demo | Preview then exact edit/undo; no Submit |
| Sensitive field | Fill Password with Example | Refused, unchanged |
| Ambiguity | Fill Notes with Duplicate | Refused (two Notes fields) |
| CSV | Export table | Actual CSV includes test inventory and formula-safe value |
| Text | Save page text | Local text download, no engine |
| Optional AI | Draft a reply saying I can attend at 3 PM and save as text file | If engine unavailable, clear error; with configured provider, explicit pairing/scope approval, actual reviewed text file; no Send click |
| Optional privacy | Summarize this page | Offline mode only uses cached model; check factual fidelity before use |

Record browser and version, edition, operating system, test, mode/provider/model shown in receipt, outcome, error, duration (seconds), expected vs actual, whether internet was disconnected, and screenshots only with synthetic content. No keys, pairing codes, private page text or credentials in feedback.

**Release gates:** build and regression suite; independent actual Lite popup acceptance on each advertised browser; manual activeTab test (fixture automation grants only synthetic localhost); actual offline privacy model when opted in; provider integration only when explicitly authorised and confirmed within quota; real site safeguards, accessibility, permissions/privacy review; Firefox signing or official store review separately. No public store submission yet.
