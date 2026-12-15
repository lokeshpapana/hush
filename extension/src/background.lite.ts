// ═══════════════════════════════════════════════════════════
// HUSH LITE — Background Service Worker (~2KB gzipped)
// Handles consent flow for cloud mode
// ═══════════════════════════════════════════════════════════

const SIDECAR_URL = "ws://127.0.0.1:9137";
const TIMEOUT_MS = 180000;
let ws: WebSocket | null = null;
const pending = new Map<string, (r: any) => void>();

function connect(): void {
  if (ws?.readyState === WebSocket.OPEN) return;
  try { ws = new WebSocket(SIDECAR_URL); } catch { schedule(); return; }
  ws.onopen = () => console.log("[Hush Lite] Connected");
  ws.onmessage = (e) => {
    try {
      const r = JSON.parse(e.data);
      const cb = pending.get(r.id);
      if (cb) { cb(r); pending.delete(r.id); }
    } catch {}
  };
  ws.onclose = () => { ws = null; schedule(); };
}

function schedule(): void { setTimeout(connect, 2000); }

function send(req: any, cb: (r: any) => void): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    cb({ ok: false, error: "Sidecar offline" }); return;
  }
  pending.set(req.id, cb);
  ws.send(JSON.stringify(req));
  setTimeout(() => {
    if (pending.has(req.id)) { pending.delete(req.id); cb({ ok: false, error: "Timeout" }); }
  }, TIMEOUT_MS);
}

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg.type === "HUSH_QUERY") {
    send({ id: crypto.randomUUID(), intent: msg.intent, context: msg.context }, (r) =>
      sendResponse({ ok: r.ok, response: r })
    );
    return true;
  }
  if (msg.type === "HUSH_CONSENT") {
    send({ id: crypto.randomUUID(), type: "CONSENT", granted: msg.granted === true }, (r) =>
      sendResponse({ ok: r.ok, response: r })
    );
    return true;
  }
  if (msg.type === "HUSH_STATUS" || msg.type === "HUSH_GET_STATUS") {
    sendResponse({ connected: ws?.readyState === WebSocket.OPEN });
    return false;
  }
  if (msg.type === "HUSH_AUTOFILL") {
    chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (!tab?.id) {
        sendResponse({ ok: false, error: "No active tab" });
        return;
      }
      chrome.tabs.sendMessage(tab.id, { type: "HUSH_AUTOFILL", suggestions: msg.suggestions })
        .then((response) => sendResponse(response))
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
    }).catch((error) => sendResponse({ ok: false, error: String(error) }));
    return true;
  }
});

connect();
console.log("[Hush Lite] Ready. Hotkey: Ctrl+Shift+H");