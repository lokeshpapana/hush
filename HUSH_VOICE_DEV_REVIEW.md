# Hush development voice input and deterministic task accuracy

Historical single-dictation checkpoint; superseded by the explicit continuous voice session described in HUSH_NEXT_UPDATE_ACCEPTANCE_20261230.md.

Private development branch based on the reviewed Hush fix tree. The approved Tasks-only store draft and its manifest are not changed; no new release or store submission is being made.

## Use (development Full or Lite)

Build from the project root with `cd extension`, `npm run build:lite` (or `npm run build`), then `cd ..`. Load only the development extension in an appropriate test browser. The Tasks view has optional **Dictate task locally**. Click to check the browser's installed local speech language pack (browser language, e.g. en-IN), allow microphone access if prompted, and then speak. Click **Stop dictation**, or let the 15-second maximum stop recognition. Edit/review the resulting task text and choose **Do task**. The usual field-target review and Apply/Undo remain separate. Cancel or close the popup to abort recognition. Hush never sends/submits automatically. Websites may independently autosave reviewed edits.

The recognizer requires both explicit local speech support and a positive local availability check. No automatic language pack installation/download, cloud recognition fallback, audio recording/storage by Hush, external API key, or new manifest permission. A browser may require its own microphone permission or separately installed local language pack. Unsupported browsers, missing packs, denied permissions and timeouts display a typed-task fallback. This earlier checkpoint had no continuous listening; the newer development candidate has an explicitly started, visible local listening session.

## Evidence (synthetic, no live provider keys or requests)

- The labelled deterministic fixture evaluates 22 independently labelled expected actions, target IDs and exact values or refusals. All 22 matched. This is a bounded fixture, not an estimate of universal real-world or LLM accuracy.
- 28 planner regression assertions, mock WebSocket and Unicode boundary checks, six synthetic DOM navigation/rollback cases, exact readback/undo, exact CSV bytes and formula escaping plus stale CSV refusal.
- Eight local voice lifecycle mock scenarios: explicit gesture-triggered start, local-only availability, local flag, stop/preview, unavailable pack, cancel/late callback, permission error, timeout and disposal. No actual audio or microphone was used.
- Existing real Edge acceptance from the earlier reviewed prototype is separate evidence; the updated development release has not been tested with a physical microphone or independently loaded packaged extension in a real browser. Cloud Playwright Chromium executable is absent; do not use the user's low-memory PC or alter signed-in profiles.

Commands: `cd extension && npm run test:tasks && npm run build:firefox && npm run test:build`. Chromium dev Full/Lite and generated Firefox variants build; actual browser support is still an acceptance gate. Do not publish the development branch as the approved store draft.
