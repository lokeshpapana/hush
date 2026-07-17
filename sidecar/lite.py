"""
Hush Lite — Ultra-Lightweight On-Device AI Sidecar
===================================================
- Model: SmolLM2-135M-Instruct (~300MB download, ~200MB RAM)
- Single file, zero config, no persistence
- Runs on CPU, localhost only
"""

import asyncio, json, sys
from pathlib import Path

# ─── Config ───
MODEL_ID = "HuggingFaceTB/SmolLM2-135M-Instruct"
PORT = 9137
HOST = "127.0.0.1"
MAX_TOKENS = 180
TEMPERATURE = 0.15

# ─── Lazy imports for fast startup ───
def _imports():
    global torch, AutoTokenizer, AutoModelForCausalLM, websockets, serve
    import torch
    from transformers import AutoTokenizer, AutoModelForCausalLM
    import websockets
    from websockets.asyncio.server import serve

# ─── Engine ───
class LiteEngine:
    def __init__(self):
        self.model = None
        self.tok = None
        self._loaded = False

    def load(self):
        if self._loaded:
            return True
        _imports()
        print(f"[Lite] Loading {MODEL_ID}...", flush=True)
        try:
            self.tok = AutoTokenizer.from_pretrained(MODEL_ID)
            if self.tok.pad_token is None:
                self.tok.pad_token = self.tok.eos_token
            self.model = AutoModelForCausalLM.from_pretrained(
                MODEL_ID,
                torch_dtype=torch.float32,
                device_map="cpu",
                low_cpu_mem_usage=True,
            )
            self.model.eval()
            self._loaded = True
            print("[Lite] Ready", flush=True)
            return True
        except Exception as e:
            print(f"[Lite] Load error: {e}", flush=True)
            raise

    def infer(self, prompt: str) -> str:
        if not self._loaded:
            self.load()
        sys_prompt = (
            "You are Hush Lite — concise, local, private.\n"
            "Rules: JSON only for forms. Plain text for chat/summary/explain. "
            "No markdown. No extra text. Max 3 sentences."
        )
        msgs = [{"role": "system", "content": sys_prompt}, {"role": "user", "content": prompt}]
        text = self.tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        inputs = self.tok(text, return_tensors="pt")
        with torch.no_grad():
            out = self.model.generate(
                **inputs,
                max_new_tokens=MAX_TOKENS,
                temperature=TEMPERATURE,
                do_sample=True,
                top_p=0.9,
                pad_token_id=self.tok.eos_token_id,
            )
        resp = self.tok.decode(out[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True)
        return resp.strip().strip("`").replace("```json", "").replace("```", "").strip()


# ─── Prompt builders ───
def build_prompt(ctx: dict, intent: str) -> str:
    title = ctx.get("title", "")
    if intent == "fill_form":
        forms = ctx.get("forms", [])
        if not forms:
            return "{}"
        f = forms[0]
        fields = f.get("fields", [])
        safe = [
            x for x in fields
            if x.get("type") in ("rating", "rating_1_5") or
               (x.get("type") in ("text", "textarea") and
                not any(k in str(x).lower() for k in ("name", "email", "phone", "address", "id", "ssn", "dob")))
        ]
        if not safe:
            return "{}"
        lines = [f'{x["label"]} ({x["type"]}, id:{x["id"]})' for x in safe]
        return (
            f"Form: {f.get('formTitle', title)}\nFields:\n" + "\n".join(lines) +
            '\n\nOutput ONLY JSON: {"ratings":{}, "text":{}}. Ratings 3-5. Text: 1-2 sentences. No personal data.'
        )
    elif intent == "reply_chat":
        msgs = ctx.get("chatMessages", [])[-4:]
        chat = "\n".join(f"{m.get('sender','')}: {m.get('text','')}" for m in msgs)
        return f"Chat:\n{chat}\n\nReply naturally (1 sentence):"
    elif intent == "summarize":
        txt = ctx.get("visibleText") or ctx.get("selectedText") or ""
        return f"Summarize in 3 bullets:\n{txt[:1500]}"
    elif intent == "explain":
        txt = ctx.get("visibleText") or ctx.get("selectedText") or ""
        return f"Explain in 2 sentences:\n{txt[:1000]}"
    return json.dumps(ctx)


def parse_response(raw: str, intent: str) -> list:
    try:
        d = json.loads(raw)
        if isinstance(d, dict) and ("ratings" in d or "text" in d):
            out = []
            for k, v in d.get("ratings", {}).items():
                out.append({
                    "fieldLabel": k, "fieldType": "rating", "fieldId": k.lower().replace(" ", "_"),
                    "suggestedValue": max(1, min(5, int(v))), "confidence": "high"
                })
            for k, v in d.get("text", {}).items():
                out.append({
                    "fieldLabel": k, "fieldType": "text", "fieldId": k.lower().replace(" ", "_"),
                    "suggestedValue": str(v)[:200], "confidence": "high"
                })
            return out
        if isinstance(d, list):
            return d
    except:
        pass
    if intent == "summarize":
        bullets = [l.strip("- •*") for l in raw.split("\n") if l.strip()]
        return [{"fieldLabel": "Summary", "fieldType": "text", "fieldId": "s",
                 "suggestedValue": "\n".join("• " + b for b in bullets[:3]), "confidence": "medium"}]
    if intent == "reply_chat":
        return [{"fieldLabel": "Reply", "fieldType": "text", "fieldId": "r",
                 "suggestedValue": raw.strip().strip('"')[:200], "confidence": "medium"}]
    if intent == "explain":
        return [{"fieldLabel": "Explanation", "fieldType": "text", "fieldId": "e",
                 "suggestedValue": raw.strip()[:300], "confidence": "medium"}]
    return [{"fieldLabel": "Result", "fieldType": "text", "fieldId": "r",
             "suggestedValue": raw[:200], "confidence": "low"}]


# ─── WebSocket handler ───
async def handle(ws, engine: LiteEngine):
    async for msg in ws:
        try:
            req = json.loads(msg)
        except:
            continue
        try:
            prompt = build_prompt(req.get("context", {}), req.get("intent", "summarize"))
            raw = engine.infer(prompt)
            sugg = parse_response(raw, req.get("intent", "summarize"))
            await ws.send(json.dumps({"id": req.get("id", "?"), "suggestions": sugg, "ok": True}))
        except Exception as e:
            print(f"[Lite] Handler error: {e}", flush=True)
            await ws.send(json.dumps({"id": req.get("id", "?"), "suggestions": [], "ok": False, "error": str(e)}))


# ─── Main ───
async def main():
    print("\n" + "="*50)
    print("  HUSH LITE  ·  SmolLM2-135M  ·  ~200MB RAM")
    print("  100% Local  ·  Zero Network  ·  No Persistence")
    print("="*50 + "\n")
    engine = LiteEngine()
    print(f"[Lite] Listening on ws://{HOST}:{PORT} (loopback only)")
    import websockets
    from websockets.asyncio.server import serve
    async with serve(lambda ws: handle(ws, engine), host=HOST, port=PORT):
        await asyncio.Future()

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[Lite] Bye.")