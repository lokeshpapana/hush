# Owner-approved Edge Add-ons listing – Hush Lite (not submitted)

## Scope decision
This is an **additive Tasks-only store target**. Build with `npm run build:edge-store-lite` from extension/. The existing Full and Lite development targets and their Suggestions workflows remain unchanged. The new target intentionally isolates the public candidate from the legacy 9137 sidecar, old extraction and rating-click handlers, and unverified legacy cloud consent/retention. The owner selected the Tasks-only scope on 29 December 2026. Optional generation through port 9138 remains available when separately configured, but core tasks work without Python, models or payment. Do not claim AI generation works without a configured engine.

**Approved name**: Hush Lite - Browser Tasks
**Short description**: Free browser tasks: reviewed form edits, undo, CSV and text exports. Optional AI uses your own local engine.
**Category**: Productivity
**Search terms**: browser tasks; form filler; CSV export; text export; local AI; productivity
**Visibility**: Intended for public search after final package checks, developer-account authorization, submission and Microsoft certification.

## Approved long description
Hush Lite turns simple commands into reviewed browser actions. Fill eligible text fields using exact text, review changes, apply them and undo if needed. Save visible or selected page text and export a reviewed table as CSV. Core page actions run in your browser and do not require an account, AI model, API key or backend.

Optional text generation is available through a separately installed and configured local companion engine. A private cached model can run offline; an optional provider connection may use your existing local provider configuration. External generation explicitly identifies the destination, shows the task text and optional page text, and asks for your approval. Provider quota and charges may apply. Hush does not automatically switch providers.

Hush does not click websites' Send or Submit controls. A website may react to or autosave your edits, so review exact changes first. It does not guarantee redaction of visible text. Use an ordinary website, click the toolbar icon and tell Hush what to do. Browser-internal or protected pages are not supported.

## Required privacy answers to review against portal
- Single purpose: user-initiated active-tab tasks (previewed field edits/undo and exports, optional reviewed text generation).
- activeTab: temporary access to the active page only after the user's toolbar/hotkey activation, to scan relevant data and act on reviewed fields.
- scripting: inject bundled task handlers only into the selected active page. Scripts are not remotely downloaded; listeners live in the page until navigation/reload.
- host_permissions: empty. No account, tabs/history, cookies, storage or all-site permissions. No tracking SDK. CSP allows only bundled scripts and loopback 9138 connection.
- Data categories: active page URL/title and site content, bounded visible/selected text, eligible fields/table data, user input; may include personal information. Local processing only by default; opt-in provider sends precisely approved task/page text externally. **Disclose access/transmission, not a blanket "no data" answer.** No developer collection endpoint or analytics; provider policies govern their retention. No hidden auto-send. Use the final approved public HTTPS privacy-policy URL, not the obsolete root PRIVACY.md.
- External code: none; provider returns text and cannot supply executable browser code. Optional companion software must be described in the listing and reviewer notes.

## Visual assets 
- `logo-300.png`: required square 300×300 PNG derived from existing Hush SVG. Manifest includes actual 16/48/128px PNG icons.
- Optional screenshots: at most six, 640×480 or 1280×800 per Microsoft guidance. Capture only the actual candidate browser UI against synthetic fixture pages, e.g. command/preview, applied receipt, CSV download, provider approval with no personal data. No fake screenshots. Promotional tiles and video optional; defer to avoid cost.
- Actual package upload through Partner Center requires archive packaging of the final build root. No archive/store upload created until release scope approved. Inspect exact package, no test host grants or credentials/scratch artifacts.

## Certification notes draft
Load the extension in Edge. Open an ordinary webpage with test form/table content, click the extension toolbar icon; no login, companion software, API key, payment or model needed for the core functionality. Review synthetic fixture and exact commands from `HUSH_LITE_REVIEW.md` (some developers can run the loopback fixture; use an equivalent plain test page if unavailable). Test exact form preview, approve, verify, undo, CSV/text download, sensitive/ambiguous refusal and no Submit. For optional AI with no local companion running, a clear offline/engine error is expected; deterministic actions still work. For optional generation, companion setup instructions will be linked only after they've been reviewed; reviewers should not be given user credentials or live pairing codes. No externally hosted services or test accounts required for the core functionality.

## Release gates
- [x] Owner approves Tasks-only public scope, listing name/text and privacy notice (29 Dec 2026).
- [ ] Confirm publisher display name, private privacy-contact channel and authorize submission.
- [x] Exact store build static checks and actual isolated Edge actions and mock-provider popup acceptance (source 669ea8f); no legacy handlers or 9137 reachability.
- [ ] Confirm manual toolbar activeTab grant in actual installed package without fixture-specific host permission. Validate browser reload, no-engine errors, and accessibility.
- [ ] Validate store icon/screenshot content, exact package manifest/version and public privacy policy/support URL.
- [ ] Confirm provider optionality/privacy and no cost; actual external provider verification only within explicit owner-authorized free quota. A privacy model is not mandatory.
- [ ] Owner provides/authorizes Microsoft developer account onboarding, reviews applicable terms and privacy disclosures. Do not submit/accept terms or create account automatically.
- [ ] Certification review and searchable-install verification after owner approval. Publication is not immediate and approval is not guaranteed.
- [ ] Firefox AMO later after real Firefox integration acceptance/signing/disclosures. Chrome Web Store developer registration fee means it is not first on a zero-spend plan; other Chromium/browser stores separately.

Official references: [Edge publication workflow](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension), [Edge Add-ons policies](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies), [Edge extension best practices](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/developer-guide/best-practices).
