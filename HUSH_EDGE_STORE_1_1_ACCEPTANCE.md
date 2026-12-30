# Hush Lite 1.1.0 Edge Add-ons candidate

Proposed update to the existing product, no new listing and no change to the
published 1.0 package. Source stacks on the reviewed 1.0 tree and draft
next-update branch. An earlier prototype package contained 10 files; it is superseded by the visible side-panel/local-model review candidate. Use the exact current review ZIP and verify its hash against the package receipt before certification.

## Candidate contents and verification

- Version 1.1.0 separate manifest/target; `activeTab`, `scripting`, and `sidePanel`; mandatory host permissions are empty. Optional `http://127.0.0.1/*` permission is requested only for the explicitly paired local model with fixed port 8878 in code and CSP. No general website host access, remote scripts or background capture.
  Store-specific content script includes Tasks and Guide, no legacy
  extraction/autofill or Suggestions mode.
- Foreground explicit local listening, optional local speech, Silent Chat
  text only, guided cursor/supported reviewed steps, safe queues and approved
  provider routing. Optional engine is configured separately; the free
  deterministic core does not require one.
- Fixed Unicode source/selection boundaries and counts, command textarea
  no silent native truncation of normalized commands, undo handle survives
  mode switches (still stale-guarded); browser acceptance of the latter is
  pending. Busy navigation protects ongoing reviewed work, and unmount stops
  future guide queue steps.
- All combined JS task/voice/model/guide/queue/credential tests passed,
  including 22/22 labelled synthetic actions and 6000 Unicode code-point
  source/selection checks. 28 sidecar unit/protocol tests passed. Four
  Full/Lite Chromium/Firefox development packages and two separate Edge
  store targets built; asset and manifest checks passed. React render
  confirms voice-first Tasks, Silent Chat no audio/actions, privacy link
  and no legacy Suggestions entry.
- Official Edge Linux stable 159.0.4402.72 downloaded from Microsoft package
  repository and SHA-256 checked against the official index. Version command
  worked. Both isolated launch attempts failed because the cloud execution
  platform refused browser process sockets. No actual package runtime from
  those attempts. Earlier Windows launch was blocked by RAM. Later isolated actual Edge toolbar activation, reviewed field edit, verification, Undo and stale-document revocation passed. Physical side-panel microphone acquisition remains unverified; corrected POST status and session start passed. The personal browser profile and 1.0 store listing were not changed.

## Must complete before submission

Actual installed Edge 1.1 browser regression, physical local microphone and
speaker compatibility, supported local speech language pack, review of
ordinary-page guide and text-only mode, final privacy/listing disclosures,
screenshots from actual 1.1 UI and review findings. The store privacy notice
and listing copy are separate proposed files under store-assets; do not
replace the previous 1.0 notice. Do not promise automatic updating until a
higher version is submitted and certified. No package or metadata submitted,
no costs and no live provider calls.

Reproduce: `cd extension && npm run test:tasks && npm run build:firefox &&
npm run build:edge-store-lite && npm run build:edge-store-next &&
npm run test:build && node scripts/test-store-next.mjs`.
Use the actual toolbar-activated test procedure in `HUSH_SIDEPANEL_REVIEW_20261230.md` for Store-next. `test-guided-browser.py` is a separate Lite/Full fixture test; its store-next mode is disabled. Test-only fixture host permissions must never enter the official package.
