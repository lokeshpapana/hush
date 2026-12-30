# Hush Lite — Browser Tasks privacy notice
**Proposed version 1.1.0 · 30 December 2026.** This notice describes the 1.1
Microsoft Edge Add-ons candidate. Version 1.0 continues to use its
[previous notice](https://github.com/lokeshpapana/hush/blob/dot/hush-edge-store-candidate-20261229/store-assets/PRIVACY.md).

## Your choices

Hush helps with user-directed browser tasks. Reviewed field editing, undo,
guided page steps, and text/CSV downloads run in your browser without an
account, paid plan, API key or mandatory model installation. Chat and
model-generated drafts require a separately configured compatible local
companion. The extension does not use an analytics SDK, remote scripts,
persistent task history or a developer-operated data collection endpoint. The optional profile stores only encrypted user-entered details on your device.

## Voice and Silent Mode

Listening is always an explicit, visible user-started activity. The
recommended speech route in this candidate is the separately installed
local model companion. For that companion route, Hush requests microphone access only after you
choose listening, enter the current pairing code shown by that companion,
explicitly approve the optional localhost connection, and the paired
service reports its verified offline model. It sends bounded 16 kHz mono
PCM blocks solely to the exact paired service on
`http://127.0.0.1:8878`. The companion is pinned to the actual extension
origin and authenticates each request with a temporary pairing code.
Audio stays on the local computer; neither Hush nor the companion writes raw recordings or retains audio files. A spoken task's text may be sent to a separately configured provider only after you review and approve the exact text/destination; no speech audio is sent to a text provider. Model weights,
runtime and API keys are not bundled. Installing or downloading a model is
a separate owner choice. The local pairing code stays in memory and is
not sent to a provider. The current Whisper Base companion supports final
utterances; an explicitly installed streaming model may provide genuine
interim text, if supported. Interim text is not executable. The local Silero speech-activity filter and browser noise suppression reduce some background activity; they are not speaker identification and cannot reliably isolate one person's voice from other speakers.

The optional host grant is for `http://127.0.0.1/*`; Chromium host match
patterns do not restrict a port. Hush's speech code and extension connect
policy restrict speech requests to port 8878. The grant is requested only
at your explicit Pair and start action and can be revoked in browser
settings. There is no general website host grant. Browser-native local
speech remains a clearly labeled legacy alternate, requiring an installed
local language pack and browser verification. It is never an automatic
fallback. The proposed store package does not bundle or configure an
external speech adapter.

The optional top-level **Enable microphone** setup page requests permission only after your deliberate click and immediately stops its temporary tracks. It does not save, transcribe or transmit audio or contact the companion. Returning to the task requires fresh page activation and pairing.

A visible listening indicator, Stop and Cancel controls are provided.
Listening stops on Stop, Silent, closing or hiding the panel, changing
modes or recognition errors. Paired model sessions are limited to 15
minutes or five minutes without final speech. Hush briefly disconnects
during its own local spoken replies to prevent echo. Only final phrases
beginning with the exact wake phrase “Hush” or “Hey Hush” are eligible for
the bounded serial waiting queue. Accepted commands can start reviewed
local task planning and requested deterministic reads/downloads. Website
edits, guided actions, profile values and external provider *text* sharing
still require the applicable review; speech cannot approve pending
actions. Stop clears pending speech and waiting commands. No background
microphone or automatic cloud fallback.

Spoken replies are optional, off by default, and use only browser-reported
local voices. You can stop playback or choose Silent Mode at any time.
**Silent Chat is text-only**: it cannot access the microphone, play speech,
inspect pages or execute browser actions. A chat message is shared with a
separately configured text provider only after exact approval.

## Private profile and form fills

My details is optional. You enter, edit, and remove ordinary contact and
personal form details yourself, using a private passphrase. Hush stores
only the encrypted profile in local extension storage using a fresh AES-GCM
nonce and a key derived from your passphrase. The passphrase and unlocked
profile are not saved in plaintext or sent to the companion engine, developer
or AI providers. Locking or leaving the profile view discards the unlocked
session. If your passphrase is lost, no recovery is provided; you can
explicitly delete/reset the encrypted profile and create a new one.

Only an explicit profile-fill request reads ordinary visible eligible text
fields on the active page. Hush shows the exact destination and each
proposed value; unknown and ambiguous fields require your input or explicit
Skip. A new answer is saved only if you choose to save it. The reviewed
profile data is then inserted into the selected website fields at your
direction; the website may independently autosave or react to the edit.
No automatic submit, password, verification, payment, financial or
highly sensitive identity/medical data entry. The encrypted profile is
separate from model prompts and never transmitted to an AI provider.
Deleting the local profile does not delete website data already submitted
or saved by that website.

## Browser data and actions

When activated on a regular web page, the extension may access the active
tab's title, URL, bounded visible/selected text, eligible form labels and
values, headings, supported control labels/states and table contents.
The extension uses this information in memory to review exact targets,
verify steps and edits, check unchanged documents, allow eligible undo or
produce a requested download. Page text can contain names, communications,
or confidential information. Hush does not track browsing history, request persistent website host access, read cookies, collect passwords/verification codes, or grant permission to all sites. Its optional localhost speech grant is described above. The side panel is visible and uses user-approved active-tab access; switching pages or targets stops or invalidates pending review. Protected fields and restricted pages are
refused. Hush does not click arbitrary buttons, site Send/Submit, purchases
or credential controls. Guided click actions are confined to reviewed
supported tabs or disclosure controls. Page scripts may still react to
reviewed field edits or supported clicks, including autosaving; Hush cannot
undo independent website effects. You control downloads and clipboard copies.
Queued browser steps require approval of the exact sequence; Hush verifies
each step, stops on a failure or changed target, and does not run additional
unapproved actions.

## Optional generation and model routing

The extension's optional companion listens only on local loopback
127.0.0.1:9138. Its initial handshake identifies configured mode, provider
and model without sending task/page text. Local cached models can process text
on your device. Local Ollama requires an existing loopback model. External
provider mode requires you to separately configure your accounts and pair the
exact extension; the temporary pairing code is used only with the local
engine, not sent to providers. No keys are packaged or copied into the
extension. External providers may include Groq, Cloudflare Workers AI and
NVIDIA's developer-model service. Text leaves the device only for the exact
reviewed request, and page context only when explicitly approved. A guide
draft may use bounded eligible control/field labels if separately approved;
the proposed steps are editable text, not automatically executed. In Silent
Chat and the text-job queue, only reviewed prompt text is sent, without page
context or earlier messages.

The optional adaptive model group shows the exact ordered model/provider
destinations before approval. Only transient errors or rate limits can lead
to an explicitly approved alternate destination; authentication, payment,
sensitive or malformed results stop. The operator must independently confirm
free-only accounts and exact models; Hush cannot verify another provider's
billing settings or guarantee free service. A text job queue runs one
reviewed request at a time and stops after the last verified result, a
failure, or the user's Stop. Provider responses may be incorrect. Third-party
providers can process or retain approved text in line with their own privacy
policies and quotas. Do not approve sensitive data for external processing.
No promise of universal redaction is made.

## Data retention and controls

The extension does not transmit task data to the developer, collect
persistent analytics, or retain an extension history across side-panel close. The optional encrypted profile persists locally until you edit or delete it, and can be locked at any time.
In-memory review/undo state remains in the active document until replaced or
navigation/reload. Downloads, clipboard copies, browser settings, local
model caches and your optional provider setup remain subject to your own
device controls. You can stop listening, cancel a pending review, stop a
sequence, clear/dismiss results, revoke browser permissions or uninstall
Hush. For external-provider access/deletion requests, use the relevant
provider's account controls or privacy policy.

Contact and source: https://github.com/lokeshpapana/hush/issues. Never
publish confidential page contents, keys, pairing codes, voice transcripts or
personal information on the public issue tracker. Private privacy inquiries:
**lokeshpapana5@gmail.com**.
