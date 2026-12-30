# Hush Lite — Browser Tasks · 1.1.0 update
**Candidate only — not submitted.** Same existing Edge Add-ons product and
India distribution; preserve current 1.0 version until certification. No new
fee or subscription.

## Store description
Get everyday browser tasks done with Hush Lite. Type a task or start an
on-device listening session when your browser supports local speech. Say “Hush” followed by a task in a hands-free session; local commands queue
while Hush works. The translucent activity panel shows real mic status, live
transcript, task progress, review and result. Review an exact form edit or
a sequence of supported page steps before applying. Hush highlights its reviewed targets, verifies supported edits and
can undo eligible text changes. Export visible tables as CSV and save text.
No account, model or API key is needed for these deterministic browser tasks.

Choose Silent Chat for text-only answers with an optional configured
companion, or request a local spoken response. Spoken new task replies are off by default. Enable them yourself, choose an available on-device voice, or use Silent Mode. The optional companion can generate drafts, summaries and answers
using your existing local model or approved, configured providers. For
approved provider groups, Hush reviews each exact destination and only
attempts permitted temporary-error fallback. External quotas and billing
depend on your provider account; do not enable accounts with paid overages.
Voice requires browser support, an installed local language pack and
microphone permission. Hush does not capture audio in the background and
does not fall back to cloud speech.

My details in Settings is an optional encrypted local profile. Enter and edit ordinary contact values, review the exact form destination and proposed values, and answer or skip unfamiliar fields. Choose whether a new answer is added to your profile. Its values are never automatically sent to model providers. Hush does not automate password or verification entry, payments, arbitrary
buttons or Send/Submit. Websites may independently react to reviewed edits.

## Permissions and privacy disclosures
- activeTab: current tab only, at user request, exact target preview/readback.
- scripting: inject packaged task/guide handlers only into the user-approved
  active tab. No persistent host permissions, history, analytics, cookies,
  remote code or background microphone.
- Data accessed: webpage content and metadata, visible/eligible labels/values,
  user-provided text and local speech transcripts, in memory. Browser mic
  access is explicitly started and local only. Optional user-approved
  external provider text transmission, no developer collection or retention.
- Private privacy contact remains the owner's previously approved address.
- [1.1 privacy notice](PRIVACY_1_1.md) must be available through a publicly
  reachable HTTPS URL before submission. Keep 1.0 notice unchanged.

## Certification test notes
1. On a regular synthetic local HTML page with eligible labeled text field,
   select Tasks, type a Fill command, review and apply, verify value and undo.
2. In Guide, review Point, supported disclosure Click, Fill, Scroll in an
   exact sequence; verify each step and no Submit or payment actions.
3. Check protected fields and restricted pages are refused; stale targets
   and failed steps stop. Dismiss receipts.
4. Start local listening on a compatible browser/device with an installed local
   language pack. Say two distinct Hush-prefixed tasks while a review is pending;
   check the live transcript, queue and verified serial processing. No voice approval
   of pending actions. Stop clears waiting tasks. Verify Silent stops listening and
   playback; local spoken response temporarily suspends then resumes the mic.
5. Optional AI requires separate local companion setup. Without it, the UI
   reports an honest connection error. Synthetic mock provider test demonstrates
   exact scope, pairing and route approval; no live account is needed to
   verify consent. The deterministic core remains available.

Final acceptance must include actual Edge install/profile checks, physical
microphone/audio compatibility and relevant privacy disclosures. Do not
submit before these are reviewed; never imply real-world universal accuracy.
