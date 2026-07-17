"""
HUSH — Sidecar Engine (Stage 3: Local ONNX Inference)

A lightweight WebSocket server that:
1. Listens on 127.0.0.1:9137 (loopback ONLY)
2. Receives structured page context (JSON)
3. Runs SmolLM2 360M via ONNX Runtime (CPU)
4. Returns suggestions as structured JSON

Total: ~90 lines. ~400MB RAM. ~350ms inference.
"""

import asyncio, json, time, os, sys
from pathlib import Path

MODEL_DIR = Path(__file__).parent / "models"
MODEL_PATH = MODEL_DIR / "smollm2-360m-finetuned-q4.onnx"
TOKENIZER_PATH = MODEL_DIR / "tokenizer.json"
MODEL_AVAILABLE = MODEL_PATH.exists() and TOKENIZER_PATH.exists()

if not MODEL_AVAILABLE:
    print("=" * 60)
    print("WARNING: Model files not found!")
    print(f"  Expected: {MODEL_PATH}")
    print(f"  Expected: {TOKENIZER_PATH}")
    print("  Run: cd finetune && python generate_data.py && python train.py")
    print("=" * 60)
    print()

try:
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer
    import websockets
    from websockets.asyncio.server import serve
except ImportError as e:
    print(f"Missing dependency: {e}")
    print("Run: pip install -r requirements.txt")
    sys.exit(1)


class HushEngine:
    def __init__(self):
        self.session = None
        self.tokenizer = None

    def load(self) -> bool:
        if not MODEL_AVAILABLE:
            print("[Hush Engine] Model not found. Running in mock mode.")
            return False
        try:
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 2
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            self.session = ort.InferenceSession(str(MODEL_PATH), sess_options=opts, providers=["CPUExecutionProvider"])
            self.tokenizer = Tokenizer.from_file(str(TOKENIZER_PATH))
            print(f"[Hush Engine] Model loaded: {MODEL_PATH.name}")
            return True
        except Exception as e:
            print(f"[Hush Engine] Failed to load model: {e}")
            return False

    def infer(self, prompt: str, max_tokens: int = 200) -> str:
        if not self.session or not self.tokenizer:
            return self._mock_infer(prompt)
        encoded = self.tokenizer.encode(prompt)
        input_ids = np.array([encoded.ids], dtype=np.int64)
        attention_mask = np.array([encoded.attention_mask], dtype=np.int64)
        outputs = self.session.run(None, {"input_ids": input_ids, "attention_mask": attention_mask})
        logits = outputs[0]
        generated_ids = []
        for _ in range(max_tokens):
            next_token = int(np.argmax(logits[0, -1, :]))
            generated_ids.append(next_token)
            if next_token in (self.tokenizer.token_to_id("</s>"), self.tokenizer.token_to_id("<|endoftext|>")):
                break
            new_input = np.array([generated_ids[-1:]], dtype=np.int64)
            new_mask = np.array([[1]], dtype=np.int64)
            input_ids = np.concatenate([input_ids, new_input], axis=1)
            attention_mask = np.concatenate([attention_mask, new_mask], axis=1)
            outputs = self.session.run(None, {"input_ids": input_ids, "attention_mask": attention_mask})
            logits = outputs[0]
        return self.tokenizer.decode(generated_ids, skip_special_tokens=True)

    def _mock_infer(self, prompt: str) -> str:
        parsed = json.loads(prompt) if prompt.strip().startswith("{") else {"raw": prompt}
        if "fields" in parsed:
            suggestions = []
            for i, field in enumerate(parsed.get("fields", [])):
                if field.get("type") in ("rating", "rating_1_5"):
                    suggestions.append({"fieldLabel": field.get("label", f"Field {i}"), "fieldType": "rating", "fieldId": field.get("id", f"f{i}"), "suggestedValue": (i % 3) + 3, "confidence": "medium"})
                else:
                    suggestions.append({"fieldLabel": field.get("label", f"Field {i}"), "fieldType": "text", "fieldId": field.get("id", f"f{i}"), "suggestedValue": f"[Mock] Constructive feedback for '{field.get('label','')}'. More practical sessions would help.", "confidence": "low"})
            return json.dumps(suggestions)
        return json.dumps([{"fieldLabel": "Response", "fieldType": "text", "fieldId": "r", "suggestedValue": "[Mock Mode] Install the fine-tuned model for real AI.", "confidence": "low"}])


def build_prompt(context: dict, intent: str) -> str:
    title = context.get("title", "Unknown page")
    if intent == "fill_form":
        forms = context.get("forms", [])
        if not forms: return json.dumps({"error": "No forms detected"})
        form = forms[0]
        fields = form.get("fields", [])
        return json.dumps({"instruction": "Fill this student feedback form honestly and diplomatically. Ratings 3-5. Text comments 2-3 sentences. Output ONLY valid JSON.", "form_title": form.get("formTitle", title), "fields": [{"label": f.get("label",""), "type": f.get("type","text"), "id": f.get("id","")} for f in fields]})
    elif intent == "reply_chat":
        msgs = context.get("chatMessages", [])
        chat = "\n".join(f"{m.get('sender','User')}: {m.get('text','')}" for m in msgs[-5:])
        return f"Recent chat:\n{chat}\n\nGenerate a friendly reply (1-2 sentences):"
    elif intent == "summarize":
        text = context.get("visibleText", context.get("selectedText", ""))
        return f"Summarize in 3 bullet points:\n\n{text[:2000]}"
    elif intent == "explain":
        text = context.get("visibleText", context.get("selectedText", ""))
        return f"Explain this code in simple English:\n\n{text[:1500]}"
    return json.dumps(context)


def parse_response(raw: str, intent: str) -> list:
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list): return parsed
        if isinstance(parsed, dict): return [parsed]
    except: pass
    if intent == "explain": return [{"fieldLabel": "Explanation", "fieldType": "text", "fieldId": "e", "suggestedValue": raw.strip(), "confidence": "medium"}]
    if intent == "summarize":
        bullets = [l.strip("- •* ") for l in raw.split("\n") if l.strip()]
        return [{"fieldLabel": "Summary", "fieldType": "text", "fieldId": "s", "suggestedValue": "\n".join(f"• {b}" for b in bullets[:3]), "confidence": "medium"}]
    if intent == "reply_chat": return [{"fieldLabel": "Suggested reply", "fieldType": "text", "fieldId": "r", "suggestedValue": raw.strip(), "confidence": "medium"}]
    return [{"fieldLabel": "Response", "fieldType": "text", "fieldId": "r", "suggestedValue": raw.strip()[:500], "confidence": "low"}]


async def handle(websocket, engine: HushEngine):
    async for message in websocket:
        start = time.time()
        try: req = json.loads(message)
        except: await websocket.send(json.dumps({"id":"?","suggestions":[],"timingMs":0,"ok":False,"error":"Invalid JSON"})); continue
        prompt = build_prompt(req.get("context",{}), req.get("intent","summarize"))
        raw = engine.infer(prompt)
        ms = int((time.time()-start)*1000)
        suggestions = parse_response(raw, req.get("intent","summarize"))
        await websocket.send(json.dumps({"id":req.get("id","?"),"suggestions":suggestions,"timingMs":ms,"ok":True}))
        print(f"[Hush] {req.get('intent')} → {len(suggestions)} suggestions in {ms}ms")


async def main():
    print("\n" + "="*50 + "\n   HUSH SIDECAR ENGINE  |  On-Device AI · Zero Cloud\n" + "="*50 + "\n")
    engine = HushEngine()
    has_model = engine.load()
    print(f"[Hush Engine] {'Model loaded.' if has_model else 'MOCK mode — install model for real AI.'}")
    print("[Hush Engine] Listening on 127.0.0.1:9137 (localhost only)")
    async with serve(lambda ws: handle(ws, engine), host="127.0.0.1", port=9137):
        await asyncio.Future()

if __name__ == "__main__":
    try: asyncio.run(main())
    except KeyboardInterrupt: print("\n[Hush Engine] Shutting down.")
