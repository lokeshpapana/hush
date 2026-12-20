// ═══════════════════════════════════════════════════════════
// HUSH LITE — Background Service Worker (~2KB gzipped)
// Handles consent flow for cloud mode
// ═══════════════════════════════════════════════════════════

const SIDECAR_URL = import.meta.env.VITE_HUSH_SIDECAR_URL || "ws://127.0.0.1:9137";
const ACCESS_TOKEN = import.meta.env.VITE_HUSH_ACCESS_TOKEN || "";
const TIMEOUT_MS = 60000;
let ws: WebSocket | null = null;
let authenticated = !ACCESS_TOKEN;
const pending = new Map<string, (r: any) => void>();
let consentGranted = false;

function connect(): void {
  if (ws?.readyState === WebSocket.OPEN) return;
  try { ws = new WebSocket(SIDECAR_URL); authenticated = !ACCESS_TOKEN; } catch { schedule(); return; }
  ws.onopen = () => {
    if (ACCESS_TOKEN) ws?.send(JSON.stringify({ type: "AUTH", token: ACCESS_TOKEN }));
    else console.log("[Hush Lite] Connected");
  };
  ws.onmessage = (e) => {
    try {
      const r = JSON.parse(e.data);
      if (r.type === "AUTH_OK") { authenticated = true; return; }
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
  if (!authenticated) { cb({ ok: false, error: "Remote engine authentication pending" }); return; }
  pending.set(req.id, cb);
  ws.send(JSON.stringify(req));
  setTimeout(() => {
    if (pending.has(req.id)) { pending.delete(req.id); cb({ ok: false, error: "Timeout" }); }
  }, TIMEOUT_MS);
}

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg.type === "HUSH_QUERY") {
    // Check if cloud mode needs consent
    if (!consentGranted && !msg.context?.isLocal) {
      sendResponse({ ok: false, response: { needsConsent: true } });
      return false;
    }
    send({ id: crypto.randomUUID(), intent: msg.intent, context: msg.context }, (r) =>
      sendResponse({ ok: r.ok, response: r })
    );
    return true;
  }
  if (msg.type === "HUSH_CONSENT") {
    consentGranted = msg.granted === true;
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === "HUSH_STATUS") {
    sendResponse({ connected: ws?.readyState === WebSocket.OPEN });
    return false;
  }
});

connect();
console.log("[Hush Lite] Ready. Hotkey: Ctrl+Shift+H");

