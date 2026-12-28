# Hush action-first prototype review

Date: 28 December 2026. Scope: synthetic localhost fixtures, isolated browser profiles, no real-site data.

## Outcome

The Full and Lite extension popups now default to an action-first task workflow. The legacy Suggestions view remains available. A command uses deterministic bounded browser actions for explicit field values, CSV/table export and text saving; generation is optional and uses the cached local model. Model output cannot choose or execute arbitrary browser actions. One reviewed Apply action verifies field readback and records an undo receipt.

## Review cycle

1. Reproduced the actual packaged Lite popup on a localhost form; typed a task, previewed a field, applied and verified the DOM value.
2. Both editions built successfully (TypeScript + Vite), existing build checks passed, 14 planner assertions passed and 3 local-engine tests passed.
3. The first real 360M browser summary test **failed**: the small model invented a community-hub claim and omitted the closure day. Changed summary behavior to source-verbatim extraction only, with clearly labeled extractive fallback if the model's selected sentences fail grounding. This does not claim abstractive accuracy.
4. Re-ran real-model suites in both isolated Edge editions. Both downloaded the exact source facts, "The synthetic library opens at 9 AM and closes at 6 PM. It is closed on Sunday." The actual local model attempt took 17.235 seconds (Lite) and 9.860 seconds (Full) in those runs and selected the labeled extractive fallback. Actual generated draft in both: "I'm available to meet at 3 PM in Room 2. Please let me know if that works for you." The popup inserted exactly that draft, read it back, verified no fixture submission, and undid it.
5. Added stale-table and cross-tab export guards and reran both deterministic browser suites: passed. The provider origin refusal test also passed for the local Action Engine.

## Verified browser evidence

- Exact two-field edit and input event count, no auto-submit on synthetic form, and restoration of both original values.
- Ambiguous, sensitive, hidden, read-only and unsupported submission requests refused.
- Stale preview, user edits after apply, document navigation and tab switching do not overwrite users' newer or unrelated fields.
- Real CSV file contained the expected quoted comma/quote cells and escaped spreadsheet formula prefix; actual multi-table selection, stale-table rejection, cross-tab rejection and downloaded visible-text artifact passed.
- Both editions still reach Suggestions mode and return to Tasks with no uncaught page errors.

The browser harness temporarily grants localhost fixture-host permission to a copy of the built extension because a programmatic headless popup does not simulate the real toolbar gesture that grants activeTab. Production manifests retain only activeTab and scripting, no pregranted hosts. Manual toolbar/hotkey activation, unrelated live-site compatibility, and Firefox distribution remain unverified. Website scripts can autosave/react to a text edit even though Hush itself never clicks Submit or Send. Model drafts and explain/answer results still need accuracy review.

## Reproduce

See README Action-first prototype section. On this PC both cached SmolLM2 model weights were found, Python 3.11 / Torch 2.14.0+cpu / Transformers 5.14.1 / WebSockets 17.0.1 and Edge were available. No model download or cloud API call was needed.

Final deterministic command: `py -3.11 -B extension/scripts/test_actions_browser.py --edition both`. Real model command: `py -3.11 -B extension/scripts/test_actions_browser.py --edition both --with-model`.
