# Hush Capabilities and Limitations

## What Hush can do

Hush is a browser extension that sends structured page context to a local sidecar engine over WebSocket at `127.0.0.1:9137`.

### Supported assistance modes

- **Form assistance:** detects common text fields, textareas, selects, and rating widgets; generates safe ratings and constructive text; marks personal or sensitive fields as needing user input.
- **Safe autofill:** writes generated values back into supported form controls after user approval.
- **Chat replies:** extracts recent chat-like messages and proposes a short reply.
- **Article summaries:** extracts visible page text and returns up to three summary bullets.
- **Code explanations:** extracts code blocks from common developer sites and explains them in plain English.
- **Page assistance:** describes headings, buttons, links, inputs, and selected text when no more specific page type is detected.
- **Local operation:** the local modes use a CPU model and do not require an account or cloud service.
- **Optional cloud mode:** a separate proxy can use an OpenAI-compatible API with PII redaction and explicit consent handling.

## Privacy and security behavior

- The browser extension requests `activeTab` and `scripting` permissions.
- Local inference uses a loopback WebSocket rather than a remote service.
- Hush does not include analytics, accounts, or persistent user history.
- The cloud mode is different from local mode: page context leaves the device when the user enables it and supplies an API key.
- The local WebSocket is bound to loopback, but it does not currently authenticate clients. A malicious local process running on the same computer could attempt to connect.

## Current limitations

### Model and inference

- The Lite engine uses SmolLM2-135M; the full Transformers engine uses SmolLM2-360M. These are small general-purpose models, so suggestions can be inaccurate, repetitive, or poorly formatted.
- The model must be downloaded separately on first use. Model files are not bundled in this repository.
- CPU inference can be slow on older machines and consumes substantial memory during the first model load.
- The ONNX/PyInstaller engine requires separately prepared model artifacts. Without them, the launcher uses the Transformers engine or development fallback.

### Browser and page support

- Hush reads the DOM; it does not understand screenshots, canvas content, images, or inaccessible shadow-DOM content.
- Form and chat detection uses page-specific HTML heuristics. Some websites will not be recognized correctly.
- Browser-protected pages such as `chrome://` pages, extension stores, and some PDF viewers cannot be scripted.
- React/Vue-controlled inputs may not accept direct autofill updates on every site.
- Checkbox controls and complex custom widgets have limited autofill support.
- Chat extraction currently targets common message DOM patterns rather than every chat application.

### Product readiness

- The project has build and prompt tests, but it does not yet have comprehensive automated browser integration tests.
- Chrome, Edge, and Firefox packaging paths exist, but compatibility should be verified on each target browser before release.
- The cloud proxy requires the user to install its additional dependencies and provide an API key.
- There is no hosted service, account system, model update mechanism, or end-user installer in the repository.
- Users should review generated content before submitting forms or sending messages.

## Recommended next improvements

1. Add Playwright tests for representative forms, chats, articles, and code pages.
2. Add framework-aware autofill using native value setters and input events.
3. Add authenticated handshakes or a per-run secret for the local WebSocket.
4. Bundle or download verified model artifacts through a release process.
5. Test and document Chrome, Edge, and Firefox releases separately.
