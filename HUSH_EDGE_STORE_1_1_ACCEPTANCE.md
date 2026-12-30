# Hush Lite 1.1.0 Edge Add-ons candidate

Proposed update to the existing product, no new listing and no change to the
published 1.0 package. Source stacks on the reviewed 1.0 tree and draft
next-update branch. Package contains 10 files, 252,685 uncompressed bytes,
84,836 compressed bytes. Exact candidate ZIP SHA-256:
`bbad68e6a414af15842cbd779d1358710c1a4b23d9d9e02a4fba228845946e1c`.

## Candidate contents and verification

- Version 1.1.0 separate manifest/target; activeTab+scripting only, no
  persistent host permissions, remote scripts or background network.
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
  those attempts. The Windows computer was under the safe memory threshold;
  no foreground browser, mic permission or user profile was changed.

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
Then `python -B scripts/test-guided-browser.py --edition store-next
--browser-executable <installed Edge executable>` using a synthetic
temporary profile. Test-only fixture host permissions must never enter the
official package.
