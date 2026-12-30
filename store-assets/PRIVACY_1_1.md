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

Listening is an explicit user-started activity. Hush asks the browser to
verify on-device speech recognition before starting and sets local-only
recognition. A visible active microphone indicator, Stop and Cancel controls
are provided. Speech is processed by the browser on the device, not uploaded
by Hush; Hush does not record or retain an audio file. Browser microphone
permission and an installed local language pack are required. If these are
unavailable, Hush offers typing and never substitutes an online recognizer.
A missing language pack may be installed only through the user's explicit
Install local speech pack action. A hands-free session stays active while
the visible panel is open and explicitly started; it stops on Stop, Silent,
close/hidden, mode changes or recognition errors. The browser may pause and
reconnect input, and it briefly disconnects during Hush's own spoken replies
to prevent echo. The one-task dictation option is bounded. The live transcript
is in memory; only final phrases beginning with “Hush” are queued, with a
bounded waiting queue and serial processing. Accepted commands can start
local task planning and requested deterministic reads/downloads. Website
edits, guided actions, profile values and external provider sharing still
require the applicable review; spoken commands cannot approve pending
actions. The waiting queue is cleared when listening stops. No background
microphone or automatic online fallback.

Spoken replies use only browser-reported local voices and are off by default.
You can read an individual response, or explicitly enable spoken new task
replies in the temporary settings panel. Choose a local voice, stop playback
at any time, or select Silent Mode to disable speech and listening. Hush never
uses external speech services or automatically enables spoken replies. Audio and microphone use are
mutually exclusive. **Silent Chat is text-only**: it cannot access the
microphone, play speech, inspect pages or execute browser actions. Like all
model text, a chat message can be sent to a user-configured provider only
after the disclosed approval.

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
or confidential information. Hush does not track browsing history, request
persistent host access, read cookies, collect passwords/verification codes,
or grant permission to all sites. Protected fields and restricted pages are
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
persistent analytics, or retain an extension history across popup close. The optional encrypted profile persists locally until you edit or delete it, and can be locked at any time.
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
