# Permissions Justification — Hush Lite

## activeTab
**Purpose:** Read the current tab's DOM when user activates extension (Ctrl+Shift+H).
**Why needed:** Core functionality — extract forms, chat messages, articles, code from the active page.
**User trigger:** Only runs after explicit user action (hotkey or toolbar click).
**Data access:** Reads DOM text content, form fields, visible text. No cookies, no storage, no history.
**Scope:** Single tab, single session, deleted on tab close.

## scripting
**Purpose:** Inject content script into active tab to extract page context.
**Why needed:** Required to run DOM extraction in page context (MV3 doesn't allow inline scripts).
**User trigger:** Only after user presses Ctrl+Shift/H or clicks extension icon.
**Cleanup:** Script removed after extraction completes.

## host_permissions: []
**None requested.** Extension only accesses active tab via activeTab permission.

## WebSocket connection (ws://127.0.0.1:9137)
**Purpose:** Communicate with local sidecar engine for AI inference.
**Why needed:** On-device AI runs in separate Python process; WebSocket is the bridge.
**Security:** Bound to localhost only. No external connections possible.
**CSP:** `connect-src ws://127.0.0.1:9137` enforced.

## No Other Permissions
- No `cookies`
- No `storage`
- No `tabs` (except activeTab)
- No `history`
- No `webNavigation`
- No `declarativeNetRequest`
- No `notifications`
- No `clipboardRead` / `clipboardWrite` (uses navigator.clipboard API in popup only)

## Data Flow Summary
1. User presses Ctrl+Shift+H
2. Extension injects content script → extracts DOM → returns context
3. Context sent via WebSocket to localhost:9137 (local AI)
4. AI returns suggestions → displayed in popup
5. All data discarded on popup close / tab close

## Privacy by Design
- Zero network requests to external servers
- No persistent storage
- No user identifiers
- No analytics/telemetry
- Open source: https://github.com/lokeshpapana/hush
