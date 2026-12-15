"""
Hush Cloud — Privacy-hardened cloud proxy
- Local PII detection & redaction before API call
- Data minimization: only send necessary context
- User consent required per WebSocket connection
- Supports local llama.cpp / Ollama endpoints
- Open source, auditable
"""
import asyncio, json, os, re, sys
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
MODEL = os.getenv("HUSH_MODEL", "gpt-4o")
API_KEY = os.getenv("HUSH_API_KEY") or os.getenv("OPENAI_API_KEY")
BASE_URL = os.getenv("HUSH_API_URL") or os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
TIMEOUT = 60

# Privacy: Require explicit consent
REQUIRE_CONSENT = os.getenv("HUSH_REQUIRE_CONSENT", "1") == "1"

if not API_KEY:
    print("ERROR: Set HUSH_API_KEY (or OPENAI_API_KEY for compatibility)")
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

def is_personal_field(field: dict) -> bool:
    description = " ".join(
        str(field.get(key) or "")
        for key in ("label", "name", "placeholder", "id")
    ).lower()
    return any(marker in description for marker in (
        "name", "email", "phone", "mobile", "address", "password",
        "ssn", "dob", "date of birth", "student id", "employee id",
        "customer id", "passport", "license", "credit", "card", "cvv",
        "bank", "salary", "aadhaar", "pan", "api_key", "token",
    ))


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
            if is_personal_field(field):
                field["type"] = "redacted"
    
    # Sanitize chat messages
    for msg in ctx.get("chatMessages", []):
        if msg.get("text"):
            msg["text"], _ = redact_pii(msg["text"])
            msg["text"] = msg["text"][:300]
    
    return ctx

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
                 not is_personal_field(x))]
        if not safe: return "{}"
        lines = [f'{x.get("label", "Field")} ({x.get("type", "text")}, id:{x.get("id", "")})' for x in safe]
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
    })
    resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"].strip()

# ─── Response Parser ───
def normalize_field_key(value: str) -> str:
    return "".join(char for char in str(value or "").lower() if char.isalnum())


def resolve_form_field(context: dict, label: str, field_type: str) -> dict | None:
    forms = context.get("forms", [])
    fields = forms[0].get("fields", []) if forms else []
    label_key = normalize_field_key(label)
    for field in fields:
        if field_type == "rating" and field.get("type") not in ("rating", "rating_1_5"):
            continue
        if field_type == "text" and field.get("type") not in ("text", "textarea"):
            continue
        if any(
            label_key == normalize_field_key(field.get(key))
            for key in ("label", "name", "placeholder", "id")
        ):
            return field
    return None


def parse_form_list(items: list, context: dict) -> list:
    suggestions = []
    for item in items:
        if not isinstance(item, dict):
            continue
        field_type = item.get("fieldType")
        if field_type not in ("rating", "text"):
            continue
        label = item.get("fieldLabel") or item.get("fieldId") or ""
        field = resolve_form_field(context, str(label), field_type)
        if field is None or (field_type == "text" and is_personal_field(field)):
            continue
        field_id = field.get("id") or field.get("name") or field.get("label") or "field"
        value = item.get("suggestedValue")
        if field_type == "rating":
            if not isinstance(value, (int, float)):
                continue
            value = max(1, min(5, int(value)))
        else:
            if not isinstance(value, str):
                continue
            value = value[:150]
        suggestions.append({
            "fieldLabel": field.get("label") or label,
            "fieldType": field_type,
            "fieldId": field_id,
            "suggestedValue": value,
            "confidence": "medium",
        })
    return suggestions


def parse(raw: str, intent: str, context: dict | None = None) -> list:
    context = context or {}
    try:
        d = json.loads(raw)
        if isinstance(d, dict) and ("ratings" in d or "text" in d):
            out = []
            for k, v in d.get("ratings", {}).items():
                field = resolve_form_field(context, str(k), "rating") if intent == "fill_form" else None
                if intent == "fill_form" and field is None:
                    continue
                try:
                    rating = max(1, min(5, int(v)))
                except (TypeError, ValueError):
                    continue
                out.append({
                    "fieldLabel": field.get("label", k) if field else k,
                    "fieldType": "rating",
                    "fieldId": (field.get("id") or field.get("name") or normalize_field_key(k)) if field else normalize_field_key(k),
                    "suggestedValue": rating,
                    "confidence": "high",
                })
            for k, v in d.get("text", {}).items():
                field = resolve_form_field(context, str(k), "text") if intent == "fill_form" else None
                if intent == "fill_form" and (field is None or is_personal_field(field)):
                    continue
                out.append({
                    "fieldLabel": field.get("label", k) if field else k,
                    "fieldType": "text",
                    "fieldId": (field.get("id") or field.get("name") or normalize_field_key(k)) if field else normalize_field_key(k),
                    "suggestedValue": str(v)[:150],
                    "confidence": "high",
                })
            return out
        if isinstance(d, list):         return parse_form_list(d, context) if intent == "fill_form" else d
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
    if intent == "fill_form":
        return []
    return [{"fieldLabel": "Result", "fieldType": "text", "fieldId": "r",
             "suggestedValue": raw[:200], "confidence": "low"}]

# ─── WebSocket Handler ───
async def handle(ws):
    consent_given = False
    async for msg in ws:
        try: req = json.loads(msg)
        except: continue
        
        # Handle consent command
        if req.get("type") == "CONSENT":
            consent_given = req.get("granted") is True
            await ws.send(json.dumps({"id": req.get("id", "?"), "ok": True, "consent": consent_given}))
            print(f"[Cloud] Consent: {'granted' if consent_given else 'denied'}")
            continue
        
        if REQUIRE_CONSENT and not consent_given:
            await ws.send(json.dumps({
                "id": req.get("id", "?"), "suggestions": [], "ok": False,
                "needsConsent": True,
                "error": "Consent required before page content can be sent to the configured API."
            }))
            continue
        
        prompt = build_prompt(req.get("context", {}), req.get("intent", "summarize"))
        try:
            raw = await call_api(prompt)
            sugg = parse(raw, req.get("intent", "summarize"), req.get("context", {}))
        except Exception as e:
            await ws.send(json.dumps({
                "id": req.get("id", "?"), "suggestions": [], "ok": False, "error": str(e)
            }))
            continue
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