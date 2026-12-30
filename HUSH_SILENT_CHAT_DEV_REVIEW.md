# Hush silent chat (private development only)

Interpretation: **text-only chat**, independent of Tasks and Suggestions. Choose Silent chat in development Full/Lite; no microphone, voice input, audio output, page inspection, exports, page edits, apply or submit. An action-like chat message remains text and cannot invoke browser tools. Switch to Tasks to explicitly request a separate reviewed browser action. Existing task, voice and Suggestions paths remain available.

Silent chat is not a substitute for a model. Use an already available optional Action Engine from this updated development checkout, not the old engine. For offline cached weights: `.\run_actions.bat --model lite` from the project root on Windows. Shared mode requires already authorized existing provider config, exact browser binding and local pairing, with a new explicit message-only approval for every turn. External providers may charge or retain approved text according to their own policies. No cloud fallback or automatic provider configuration. No new permissions or store submission.

Each chat turn sends only the exact current text, never a webpage or previous turns. The popup displays temporary transcript history; changing views or closing it may clear history. Repeat context manually when needed. AI output is text, not proof of browser work, and can be inaccurate. If the engine is unavailable, the UI reports the actual connection error rather than fabricating an answer.

## Verification

- Mock browser-side loopback transport: descriptor-only preflight, explicit scope and pairing, refusal without approval; action-like input stays chat, no page/voice APIs are accessible, local route works, missing engine and empty input fail clearly.
- Actual Python loopback server with mocked provider: chat mode rejects page context and approvals that include page data before any provider request; an approved chat input produces a text reply with a no-action system prompt. 4 local engine + 11 provider + 6 protocol tests pass.
- Prior 22/22 labelled deterministic task fixture and voice lifecycle regressions remain green. No actual provider call or microphone access.
- Dev Full/Lite Chromium and generated Firefox builds tested; actual extension UI and local/live model chat reply remain pending. Approved Tasks-only store draft not rebuilt or changed.

Reproduce: `python -B sidecar/test_action_engine.py`, `python -B sidecar/test_shared_provider.py`, `python -B sidecar/test_shared_provider_protocol.py`; then `cd extension`, `npm run test:tasks`, `npm run build:firefox`, `npm run test:build`.
