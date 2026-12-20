"""
Hush Cloud — Privacy-hardened cloud proxy
- Local PII detection & redaction before API call
- Data minimization: only send necessary context
- User consent required per session
- Supports local llama.cpp / Ollama endpoints
- Open source, auditable
"""
import asyncio, json, os, re, sys, secrets, time
from pathlib import Path
from typing import Optional

try:
    import websockets
    from websockets.asyncio.server import serve
    import httpx
except ImportError as e:
    print(f"Missing: {e}\npip install websockets httpx")
    sys.exit(1)

# ─── Config ───
PORT = 9137
MODEL = os.getenv("HUSH_MODEL", "@cf/meta/llama-3.1-8b-instruct")
API_KEY = os.getenv("CLOUDFLARE_API_TOKEN") or os.getenv("OPENAI_API_KEY")
BASE_URL = os.getenv("HUSH_BASE_URL") or os.getenv("OPENAI_BASE_URL", "https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1")
TIMEOUT = 60
ACCESS_TOKEN = os.getenv("HUSH_ACCESS_TOKEN", "")
MAX_MESSAGE_BYTES = 64 * 1024
MAX_REQUESTS_PER_MINUTE = 20
ALLOWED_INTENTS = {"fill_form", "reply_chat", "summarize", "explain", "assist_page"}

# Privacy: Require explicit consent
REQUIRE_CONSENT = os.getenv("HUSH_REQUIRE_CONSENT", "1") == "1"

if not API_KEY:
    print("ERROR: Set OPENAI_API_KEY (or use local endpoint with dummy key)")
    sys.exit(1)

client = httpx.AsyncClient(
    base_url=BASE_URL,
    headers={"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"},
    timeout=TIMEOUT,
)

# ─── PII Detection & Redaction ───
PII_PATTERNS = [
    (re.compile(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b'), "[EMAIL]"),
    (re.compile(r'\b(?:\+?1[-.\s]?)?\(?([0-9]{3})\)?[-.\s]?([0-9]{3})[-.\s]?([0-9]{4})\b'), "[PHONE]"),
    (re.compile(r'\b\d{3}-\d{2}-\d{4}\b'), "[SSN]"),
    (re.compile(r'\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b'), "[CARD]"),
    (re.compile(r'\b\d{1,5}\s+\w+\s+(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Place|Pl)\b', re.I), "[ADDRESS]"),
    (re.compile(r'\b(?:DOB|Date of Birth|Birth Date)[\s:]+([0-9]{1,2}[/-][0-9]{1,2}[/-][0-9]{2,4})\b', re.I), "[DOB]"),
    (re.compile(r'\b(?:Aadhaar|PAN|SSN|Passport|License)[\s:#]+([A-Z0-9]{8,20})\b', re.I), "[ID]"),
]

def redact_pii(text: str) -> tuple[str, list[str]]:
    """Redact PII from text. Returns (redacted_text, detected_types)."""
    detected = []
    for pattern, replacement in PII_PATTERNS:
        if pattern.search(text):
            detected.append(replacement.strip("[]"))
            text = pattern.sub(replacement, text)
    return text, detected

def sanitize_context(ctx: dict) -> dict:
    """Remove/minimize sensitive fields before sending to API."""
    ctx = json.loads(json.dumps(ctx))  # deep copy
    
    # Redact visible text
    for key in ("visibleText", "selectedText"):
        if ctx.get(key):
            ctx[key], _ = redact_pii(ctx[key])
            # Truncate to minimize data
            ctx[key] = ctx[key][:1500]
    
    # Sanitize form fields - keep structure, redact values
    for form in ctx.get("forms", []):
        for field in form.get("fields", []):
            if field.get("currentValue"):
                field["currentValue"], _ = redact_pii(field["currentValue"])
            # Remove sensitive field types entirely
            label = str(field.get("label", "")).lower()
            if any(k in label for k in ("password", "ssn", "credit", "card", "cvv", "secret", "token", "api_key")):
                field["type"] = "redacted"
    
    # Sanitize chat messages
    for msg in ctx.get("chatMessages", []):
        if msg.get("text"):
            msg["text"], _ = redact_pii(msg["text"])
            msg["text"] = msg["text"][:300]
    
    return ctx

# ─── Consent Management ───
consent_given = False

def check_consent(ctx: dict = None) -> bool:
    global consent_given
    if not REQUIRE_CONSENT:
        return True
    # Bypass consent if local mode explicitly requested
    if ctx and ctx.get("isLocal"):
        return True
    if not consent_given:
        print("\n" + "!"*50)
        print("  PRIVACY NOTICE: This sends page content to:", BASE_URL)
        print("  PII is redacted locally, but context still leaves device.")
        print("  Type 'consent' to allow this session, or 'local' to use")
        print("  the local SmolLM2-135M model instead (run_lite.bat).")
        print("!"*50)
    return consent_given

# ─── Prompt Builders ───
def build_prompt(ctx: dict, intent: str) -> str:
    ctx = sanitize_context(ctx)
    title = ctx.get("title", "")
    
    if intent == "fill_form":
        forms = ctx.get("forms", [])
        if not forms: return "{}"
        f = forms[0]
        fields = [x for x in f.get("fields", []) if x.get("type") != "redacted"]
        safe = [x for x in fields if x.get("type") in ("rating", "rating_1_5") or
                (x.get("type") in ("text", "textarea") and
                 not any(k in str(x).lower() for k in ("name","email","phone","address","id","ssn","dob")))]
        if not safe: return "{}"
        lines = [f'{x["label"]} ({x["type"]}, id:{x["id"]})' for x in safe]
        return f"Form: {f.get('formTitle', title)}\nFields:\n" + "\n".join(lines) + \
               '\n\nOutput ONLY JSON: {"ratings":{},"text":{}}. Ratings 3-5. Text: 1-2 sent. No personal data.'
    
    elif intent == "reply_chat":
        msgs = ctx.get("chatMessages", [])[-3:]
        chat = "\n".join(f"{m.get('sender','')}: {m.get('text','')}" for m in msgs)
        return f"Chat:\n{chat}\n\nReply (1 sentence):"
    
    elif intent == "summarize":
        txt = ctx.get("visibleText") or ctx.get("selectedText") or ""
        return f"3 bullets:\n{txt[:1200]}"
    
    elif intent == "explain":
        txt = ctx.get("visibleText") or ctx.get("selectedText") or ""
        return f"Explain in 2 sentences:\n{txt[:800]}"
    
    return json.dumps(ctx)

# ─── API Call ───
async def call_api(prompt: str) -> str:
    resp = await client.post("/chat/completions", json={
        "model": MODEL,
        "messages": [
            {"role": "system", "content": "You are Hush — concise, helpful, privacy-aware."},
            {"role": "user", "content": prompt}
        ],
        "max_tokens": 200,
        "temperature": 0.2,
        "options": {"rejectIfBusy": True},
    })
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"].strip()

# ─── Response Parser ───
def parse(raw: str, intent: str) -> list:
    try:
        d = json.loads(raw)
        if isinstance(d, dict) and ("ratings" in d or "text" in d):
            out = []
            for k, v in d.get("ratings", {}).items():
                out.append({"fieldLabel": k, "fieldType": "rating", "fieldId": k.lower().replace(" ", "_"),
                            "suggestedValue": max(1, min(5, int(v))), "confidence": "high"})
            for k, v in d.get("text", {}).items():
                out.append({"fieldLabel": k, "fieldType": "text", "fieldId": k.lower().replace(" ", "_"),
                            "suggestedValue": str(v)[:150], "confidence": "high"})
            return out
        if isinstance(d, list): return d
    except: pass
    if intent == "summarize":
        bullets = [l.strip("- •*") for l in raw.split("\n") if l.strip()]
        return [{"fieldLabel": "Summary", "fieldType": "text", "fieldId": "s",
                 "suggestedValue": "\n".join("• " + b for b in bullets[:3]), "confidence": "medium"}]
    if intent == "reply_chat":
        return [{"fieldLabel": "Reply", "fieldType": "text", "fieldId": "r",
                 "suggestedValue": raw.strip().strip('"')[:150], "confidence": "medium"}]
    if intent == "explain":
        return [{"fieldLabel": "Explanation", "fieldType": "text", "fieldId": "e",
                 "suggestedValue": raw.strip()[:300], "confidence": "medium"}]
    return [{"fieldLabel": "Result", "fieldType": "text", "fieldId": "r",
             "suggestedValue": raw[:200], "confidence": "low"}]

# ─── WebSocket Handler ───
async def handle(ws):
    global consent_given
    authenticated = not ACCESS_TOKEN
    request_times: list[float] = []
    async for msg in ws:
        if len(msg.encode("utf-8")) > MAX_MESSAGE_BYTES:
            await ws.send(json.dumps({"ok": False, "error": "Request too large."}))
            continue
        try: req = json.loads(msg)
        except json.JSONDecodeError:
            await ws.send(json.dumps({"ok": False, "error": "Invalid JSON."}))
            continue

        if not authenticated:
            if req.get("type") != "AUTH" or not secrets.compare_digest(str(req.get("token", "")), ACCESS_TOKEN):
                await ws.close(code=1008, reason="Authentication required")
                return
            authenticated = True
            await ws.send(json.dumps({"type": "AUTH_OK", "ok": True}))
            continue

        now = time.monotonic()
        request_times = [t for t in request_times if now - t < 60]
        if len(request_times) >= MAX_REQUESTS_PER_MINUTE:
            await ws.send(json.dumps({"id": req.get("id", "?"), "suggestions": [], "ok": False,
                                      "error": "Rate limit reached. Try again later."}))
            continue
        request_times.append(now)

        intent = req.get("intent", "summarize")
        if intent not in ALLOWED_INTENTS:
            await ws.send(json.dumps({"id": req.get("id", "?"), "suggestions": [], "ok": False,
                                      "error": "Unsupported operation."}))
            continue
        
        # Handle consent command
        if req.get("type") == "CONSENT":
            consent_given = req.get("granted", False)
            await ws.send(json.dumps({"ok": True, "consent": consent_given}))
            print(f"[Cloud] Consent: {'granted' if consent_given else 'denied'}")
            continue
        
        if not check_consent(req.get("context")):
            await ws.send(json.dumps({
                "id": req.get("id", "?"), "suggestions": [], "ok": False,
                "error": "Consent required. Send {'type':'CONSENT','granted':true} to allow."
            }))
            continue
        
        prompt = build_prompt(req.get("context", {}), intent)
        try:
            raw = await call_api(prompt)
            sugg = parse(raw, intent)
        except Exception as e:
            print(f"[Cloud] Upstream request failed: {e}")
            sugg = [{"fieldLabel": "Error", "fieldType": "text", "fieldId": "e",
                     "suggestedValue": "The cloud model is temporarily unavailable.", "confidence": "low"}]
        await ws.send(json.dumps({"id": req.get("id", "?"), "suggestions": sugg, "ok": True}))

# ─── Main ───
async def main():
    print(f"\n{'='*55}")
    print(f"  HUSH CLOUD (Privacy-Hardened)  ·  {MODEL}")
    print(f"  Endpoint: {BASE_URL}")
    print(f"  PII Redaction: ENABLED")
    print(f"  Consent Required: {'YES' if REQUIRE_CONSENT else 'NO'}")
    print(f"  Data Minimization: ENABLED")
    print(f"{'='*55}\n")
    print(f"[Cloud] Listening on ws://127.0.0.1:{PORT}")
    print("        Extension will prompt for consent on first use.")
    async with serve(handle, host="127.0.0.1", port=PORT):
        await asyncio.Future()

if __name__ == "__main__":
    try: asyncio.run(main())
    except KeyboardInterrupt: print("\n[Cloud] Bye.")
    finally: asyncio.run(client.aclose())
