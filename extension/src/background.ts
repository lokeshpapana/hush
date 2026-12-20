// ═══════════════════════════════════════════════════════════
// HUSH — Background Service Worker (Stage 2)
// Bridges content script ↔ sidecar via localhost WebSocket
// ═══════════════════════════════════════════════════════════

import type { HushRequest, HushResponse } from "./lib/types";

const SIDECAR_URL = import.meta.env.VITE_HUSH_SIDECAR_URL || "ws://127.0.0.1:9137";
const ACCESS_TOKEN = import.meta.env.VITE_HUSH_ACCESS_TOKEN || "";
const REQUEST_TIMEOUT_MS = 60000;
let ws: WebSocket | null = null;
let authenticated = !ACCESS_TOKEN;
let reconnectAttempts = 0;
const pendingRequests = new Map<string, (r: HushResponse) => void>();

function connect(): void {
  if (ws && ws.readyState === WebSocket.OPEN) return;
  try { ws = new WebSocket(SIDECAR_URL); authenticated = !ACCESS_TOKEN; } catch { scheduleReconnect(); return; }

  ws.onopen = () => {
    reconnectAttempts = 0;
    if (ACCESS_TOKEN) ws?.send(JSON.stringify({ type: "AUTH", token: ACCESS_TOKEN }));
    else { console.log("[Hush] Connected to engine"); broadcastStatus("connected"); }
  };
  ws.onmessage = (event) => {
    try {
      const resp: HushResponse = JSON.parse(event.data);
      if (resp.id === undefined && (resp as any).type === "AUTH_OK") {
        authenticated = true;
        broadcastStatus("connected");
        return;
      }
      const cb = pendingRequests.get(resp.id);
      if (cb) { cb(resp); pendingRequests.delete(resp.id); }
    } catch (e) { console.error("[Hush] Parse error:", e); }
  };
  ws.onclose = () => { ws = null; broadcastStatus("disconnected"); scheduleReconnect(); };
}

function scheduleReconnect(): void {
  if (reconnectAttempts >= 10) { broadcastStatus("disconnected"); return; }
  reconnectAttempts++;
  setTimeout(connect, 2000 * Math.min(reconnectAttempts, 5));
}

function send(req: HushRequest, callback: (r: HushResponse) => void): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    callback({ id: req.id, suggestions: [], timingMs: 0, ok: false, error: "Sidecar not connected" });
    return;
  }
  if (!authenticated) { callback({ id: req.id, suggestions: [], timingMs: 0, ok: false, error: "Remote engine authentication pending" }); return; }
  pendingRequests.set(req.id, callback);
  ws.send(JSON.stringify(req));
  setTimeout(() => {
    if (pendingRequests.has(req.id)) { pendingRequests.delete(req.id); callback({ id: req.id, suggestions: [], timingMs: REQUEST_TIMEOUT_MS, ok: false, error: "Timeout" }); }
  }, REQUEST_TIMEOUT_MS);
}

function broadcastStatus(status: string): void {
  chrome.runtime.sendMessage({ type: "HUSH_STATUS", status }).catch(() => {});
}

// Message handlers
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "HUSH_GET_STATUS") { sendResponse({ connected: ws !== null && ws.readyState === WebSocket.OPEN }); return false; }
  if (msg.type === "HUSH_QUERY") {
    send({ id: crypto.randomUUID(), intent: msg.intent, context: msg.context }, (resp) => { sendResponse({ ok: resp.ok, response: resp }); });
    return true;
  }
  if (msg.type === "HUSH_AUTOFILL") {
    chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (!tab?.id) return;
      chrome.tabs.sendMessage(tab.id, { type: "HUSH_AUTOFILL", suggestions: msg.suggestions }).then(r => sendResponse(r)).catch(e => sendResponse({ ok: false, error: String(e) }));
    });
    return true;
  }
});

connect();
chrome.runtime.onInstalled.addListener(() => console.log("[Hush] Installed. Run hush-engine to start."));
console.log("[Hush] Background worker started.");

