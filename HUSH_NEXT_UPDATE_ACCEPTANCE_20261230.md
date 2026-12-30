# Hush next update — private development acceptance

Published Hush Lite 1.0.0 remains live and unchanged. This is a development
candidate based on exact published source tree
61d0128a4b6fa88ad7771b08609f53670d502fdf. No Microsoft submission or installation in a user browser was performed. Review-only source branches do not change the live store release.

## Voice-first and silent modes
- Start listening is the primary action in the Tasks workspace. Continuous
  local speech recognition re-arms while the popup is visible and the
  explicitly started session is active. Stop to obtain editable transcript.
  It ends when hidden/closed, on mode switch or recognition error, after 15
  minutes or five minutes without final speech. Single dictation remains.
- Read-aloud is optional and explicitly clicked, uses only a confirmed
  localService browser voice, stops on request or when listening begins.
  It never uses an external voice service. Silent Chat stays text-only.
- Glass surfaces, calm labels, visible microphone state, and dismissible
  replies/receipts; browser popup compositing itself may be opaque to the
  webpage. On-page guide pointer uses a translucent closed-shadow overlay.
  No external image assets or additional extension permissions.

## Guided browser operations
Open Guide on an ordinary active HTTPS/HTTP page, write or dictate up to
eight explicit steps, for example:
    Point to Overview
    Click Details
    Fill Feedback with Great work
    Scroll down
Review exact steps. Run one reviewed step, or explicitly approve the full
shown sequence. Each step freshly resolves its target and checks the same
document, unique exact label, visible unobstructed position and one-use
review token; the next only begins after a verified result. Stop immediately
or after any in-flight operation. Only the latest eligible verified text edit
can be undone if its values have not changed since; a newer verified edit
replaces the previous undo receipt. Clicks restricted to tabs and local disclosure
controls outside forms, with expected state verification. Hush refuses
password/verification, payment, restricted browser pages, arbitrary buttons,
submissions and sensitive fields; page scripts may still react to safe
clicks or autosave edits. The pointer is visible in the page, not OS mouse.
No native desktop automation.

"Ask Hush to draft steps" collects only bounded eligible field/heading/
control labels for optional approved model planning. The exact public task
and selected label data are reviewed before any external transmission.
Generated lines remain editable and must be reviewed before the guide runs.

## Adaptive free-only model group and text queue
Browser edits, scroll, pointer, CSV and text export are model-free.
If the operator explicitly attests each selected account/model is free-only,
the loopback development sidecar offers configured NVIDIA, Groq and
Cloudflare in an exact reviewed route. Routine requests prefer configured
Groq 20B or NVIDIA Lightning and Cloudflare; research/complex planning
prefers configured NVIDIA Super VL. No unapproved models or providers.
Each provider attempt is bounded; only temporary errors or rate limits may
lead to the next *approved* provider. Auth/payment/sensitive/malformed replies
stop. Actual account billing cannot be guaranteed by an API response.
The text queue previews one to four exact job prompts and their individual
model orders; dispatches the next only after the first returns. Stop blocks
future jobs; failed requests are never silently skipped. Outputs are
answers/drafts only, not executed actions. The guide handles reviewed actions.

## Evidence and remaining gates
- Combined deterministic planner and DOM assertions, 22/22 labelled fixture
  accuracy checks, guide and legacy credential/stale/navigation guards,
  approved browser queue and model queue tests, mock local voice lifecycle,
  mock spoken response and provider transport/consent/route tests passed.
- 28 combined Python sidecar and loopback protocol tests passed. No real
  Hush provider call or actual account billing verification.
- Full and Lite Chromium builds, Full and Lite Firefox packages, isolated
  store build and assets checks passed. Production permissions remain
  activeTab+scripting, no persistent host permissions.
- Actual packaged-browser guide integration test provided in
  extension/scripts/test-guided-browser.py but blocked: cloud Chromium
  wrapper lacked /usr/lib/chromium/chromium. Physical mic/speaker, installed
  extension store-origin acceptance, browser UI appearance, real provider
  account limits, and representative supported websites still require
  acceptance. Previous store 1.0.0 has no new Guide/voice/queue features.

## Repeat verification (30 December)
The combined task/voice/guide/queue tests, all 28 sidecar tests, four development builds, isolated store build and build-assets checks were rerun successfully. The working PC had less than 600 MiB available, and this cloud browser runner lacked an extension-capable Chromium executable. Actual packaged-browser and physical microphone acceptance are still required before considering a store update.
