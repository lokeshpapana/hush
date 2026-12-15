"""
HUSH — Sidecar Engine (Transformers Version)
Uses the base SmolLM2 360M Instruct directly via HuggingFace transformers.
NO fine-tuning needed. NO ONNX conversion needed.

pip install transformers torch accelerate
python main_transformers.py
"""

import asyncio, json, time, sys
from pathlib import Path

MODEL_ID = "HuggingFaceTB/SmolLM2-360M-Instruct"
# MODEL_ID = "HuggingFaceTB/SmolLM2-135M-Instruct"  # Even smaller: try this if RAM is tight

PERSONAL_FIELD_HINTS = (
    "name", "email", "phone", "mobile", "address", "city", "state", "zip",
    "postal", "country", "password", "dob", "date of birth", "age", "gender",
    "id", "roll", "student", "employee", "company", "school", "college",
    "aadhaar", "pan", "ssn", "card", "bank", "salary",
)

SAFE_TEXT_HINTS = (
    "feedback", "comment", "suggestion", "review", "message", "description",
    "issue", "problem", "reason", "why", "summary", "explain", "opinion",
    "improvement", "experience", "question", "answer",
)

class HushEngine:
    def __init__(self):
        self.model = None
        self.tokenizer = None
        self.torch = None

    def load(self):
        try:
            import torch
            from transformers import AutoTokenizer, AutoModelForCausalLM
        except ImportError as e:
            print(f"Missing dependency: {e}")
            print("Run: pip install transformers torch accelerate websockets")
            sys.exit(1)

        self.torch = torch
        print(f"[Hush Engine] Loading {MODEL_ID}...")
        print("  (First run will download ~700MB from HuggingFace. This is one-time.)")
        print()

        self.tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
        if self.tokenizer.pad_token is None:
            self.tokenizer.pad_token = self.tokenizer.eos_token

        self.model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID,
            torch_dtype=torch.float32,          # CPU-friendly
            device_map="cpu",
            low_cpu_mem_usage=True,
        )
        self.model.eval()
        print(f"[Hush Engine] Model loaded successfully!")
        return True

    def infer(self, prompt: str, max_tokens: int = 256) -> str:
        if self.model is None or self.tokenizer is None:
            return json.dumps([{"fieldLabel":"Error","fieldType":"text","fieldId":"e",
                "suggestedValue":"Model not loaded.","confidence":"low"}])

        # Strong system prompt with explicit output format instructions
        system_prompt = (
            "You are Hush, an on-device AI assistant that runs 100% locally. "
            "You are concise, helpful, and privacy-respecting.\n\n"
            "CRITICAL OUTPUT RULES:\n"
            "- For FORM FILLING: Output ONLY this exact JSON format: "
            '{"ratings":{"Label1":4,"Label2":3},"text":{"Label3":"your comment here"}}\n'
            "- For CHAT REPLIES: Output ONLY the reply message, 1-2 sentences. No JSON, no quotes.\n"
            "- For SUMMARIES: Output ONLY bullet points prefixed with •, 3 bullets max.\n"
            "- For CODE EXPLANATIONS: Output plain English, 2-4 sentences.\n"
            "- For PAGE ASSISTANCE: Output ONLY bullet points prefixed with •, 5 bullets max.\n"
            "- NEVER include markdown code fences, explanations, or extra text outside the output format."
        )

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt},
        ]

        formatted = self.tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True
        )

        inputs = self.tokenizer(formatted, return_tensors="pt")

        with self.torch.no_grad():
            outputs = self.model.generate(
                **inputs,
                max_new_tokens=max_tokens,
                temperature=0.2,           # Very low temp for reliable structured output
                do_sample=True,
                top_p=0.9,
                pad_token_id=self.tokenizer.eos_token_id,
            )

        response = self.tokenizer.decode(
            outputs[0][inputs["input_ids"].shape[1]:],
            skip_special_tokens=True
        )

        # Strip markdown fences that small models sometimes emit
        response = response.strip()
        if response.startswith("```"):
            lines = response.split("\n")
            response = "\n".join(lines[1:]) if len(lines) > 1 else response
        if response.endswith("```"):
            response = response[:-3].strip()

        return response


def norm(text) -> str:
    return "".join(ch for ch in str(text or "").lower() if ch.isalnum())


def field_label(field: dict) -> str:
    return str(field.get("label") or field.get("placeholder") or field.get("name") or field.get("id") or "Field")


def field_text(field: dict) -> str:
    return " ".join(str(field.get(k, "")) for k in ("label", "name", "placeholder", "id")).lower()


def is_personal_field(field: dict) -> bool:
    haystack = field_text(field)
    return any(hint in haystack for hint in PERSONAL_FIELD_HINTS)


def is_safe_text_field(field: dict) -> bool:
    if is_personal_field(field):
        return False
    haystack = field_text(field)
    return field.get("type") == "textarea" or any(hint in haystack for hint in SAFE_TEXT_HINTS)


def form_fields(context: dict) -> list[dict]:
    forms = context.get("forms", [])
    return forms[0].get("fields", []) if forms else []


def should_mark_needs_input(field: dict) -> bool:
    kind = field.get("type")
    if kind in ("rating", "rating_1_5"):
        return False
    if kind in ("text", "textarea"):
        return not is_safe_text_field(field)
    return kind in ("select", "checkbox")


def resolve_form_field(context: dict, label: str, wanted_type: str) -> dict | None:
    label_key = norm(label)
    fields = form_fields(context)
    preferred = [f for f in fields if wanted_type == "rating" and f.get("type") in ("rating", "rating_1_5")]
    if wanted_type == "text":
        preferred = [f for f in fields if f.get("type") in ("text", "textarea")]
    for field in preferred + fields:
        keys = [norm(field.get(k)) for k in ("label", "name", "placeholder", "id")]
        if any(label_key and (label_key == key or label_key in key or key in label_key) for key in keys if key):
            return field
    return None


def add_needs_input_fields(suggestions: list[dict], context: dict) -> list[dict]:
    seen = {s.get("fieldId") for s in suggestions}
    for field in form_fields(context):
        fid = field.get("id") or field.get("name") or field_label(field)
        if fid in seen or not should_mark_needs_input(field):
            continue
        suggestions.append({
            "fieldLabel": field_label(field),
            "fieldType": "needs_input",
            "fieldId": fid,
            "suggestedValue": "Needs your input. Hush will not invent personal or sensitive data.",
            "confidence": "low",
        })
    return suggestions


def build_prompt(context: dict, intent: str) -> str:
    title = context.get("title", "Unknown page")

    if intent == "fill_form":
        forms = context.get("forms", [])
        if not forms:
            return "No forms detected on this page."

        form = forms[0]
        form_title = form.get("formTitle", title)
        fields = form.get("fields", [])

        # Separate safe generated fields from fields that need the user's facts.
        rating_fields = [f for f in fields if f.get("type") in ("rating", "rating_1_5")]
        text_fields = [f for f in fields if f.get("type") in ("text", "textarea") and is_safe_text_field(f)]
        skipped_fields = [f for f in fields if should_mark_needs_input(f)]

        rating_lines = "\n".join(f'  "{field_label(f)}" (1-5 scale, id: {f.get("id","")})' for f in rating_fields) or "  none"
        text_lines = "\n".join(f'  "{field_label(f)}" (write 1-3 sentences, id: {f.get("id","")})' for f in text_fields) or "  none"
        skipped_lines = "\n".join(f'  "{field_label(f)}" (needs user input)' for f in skipped_fields) or "  none"

        return (
            f"FILL THIS FORM:\n"
            f"Form: {form_title}\n\n"
            f"Safe rating fields to score:\n{rating_lines}\n\n"
            f"Safe text fields to write:\n{text_lines}\n\n"
            f"Fields that need user input and must NOT be invented:\n{skipped_lines}\n\n"
            f"EXAMPLE OUTPUT:\n"
            f'{{"ratings":{{"Teaching clarity":4,"Course content":5}},"text":{{"Suggestions":"Include more hands-on labs to reinforce concepts. The lectures were well-paced."}}}}\n\n'
            f"Now generate your response. Fill only the safe fields listed above. "
            f"Do not invent names, emails, phone numbers, addresses, IDs, schools, companies, salary, dates, or private facts. "
            f"Be honest, diplomatic, and specific. Mix ratings between 3-5. Output ONLY valid JSON."
        )

    elif intent == "reply_chat":
        msgs = context.get("chatMessages", [])
        if not msgs:
            return "No recent messages found."

        chat = "\n".join(f"{m.get('sender','User')}: {m.get('text','')}" for m in msgs[-5:])
        return (
            f"RECENT CHAT MESSAGES:\n{chat}\n\n"
            f"Write a friendly, contextually appropriate reply. Be natural, not robotic. "
            f"Output ONLY the reply text — no quotes, no JSON, no prefix."
        )

    elif intent == "summarize":
        text = (context.get("visibleText") or context.get("selectedText") or "")
        if not text.strip():
            return "No text content found on this page to summarize."

        return (
            f"TEXT TO SUMMARIZE:\n{text[:2000]}\n\n"
            f"Summarize the key points in exactly 3 bullet points. "
            f"Format: • first point\n• second point\n• third point\n"
            f"Output ONLY the bullets, no introduction or closing."
        )

    elif intent == "explain":
        text = (context.get("visibleText") or context.get("selectedText") or "")
        if not text.strip():
            return "No code found on this page to explain."

        return (
            f"CODE TO EXPLAIN:\n{text[:1500]}\n\n"
            f"Explain what this code does in 2-4 plain English sentences. "
            f"Focus on: what problem it solves and how it works at a high level. "
            f"Output ONLY the explanation."
        )

    elif intent == "assist_page":
        signals = context.get("pageSignals", {}) or {}
        selected = context.get("selectedText") or ""
        text = context.get("visibleText") or ""
        return (
            f"ASSIST WITH THIS PAGE:\n"
            f"Title: {title}\n"
            f"URL: {context.get('url', '')}\n"
            f"Headings: {', '.join(signals.get('headings', [])[:8]) or 'none'}\n"
            f"Buttons/actions: {', '.join(signals.get('buttons', [])[:10]) or 'none'}\n"
            f"Links: {', '.join(signals.get('links', [])[:10]) or 'none'}\n"
            f"Inputs: {', '.join(signals.get('inputs', [])[:10]) or 'none'}\n"
            f"Selected text: {selected[:600] or 'none'}\n"
            f"Visible text: {text[:1800] or 'none'}\n\n"
            f"Explain what this page appears to be, the useful actions available, important details, "
            f"and how Hush can help next. Output ONLY 3-5 bullet points."
        )

    return json.dumps(context)


def parse_response(raw: str, intent: str, context: dict | None = None) -> list:
    """Parse raw model output into structured suggestions. Multiple fallback strategies."""
    # Strategy 1: Clean JSON parse (try direct, then extract from text)
    for attempt in [raw, extract_json_substring(raw)]:
        if not attempt:
            continue
        try:
            parsed = json.loads(attempt)
            suggestions = []
            if "ratings" in parsed:
                for label, val in parsed["ratings"].items():
                    if isinstance(val, (int, float)):
                        field = resolve_form_field(context or {}, str(label), "rating") if intent == "fill_form" else None
                        suggestions.append({"fieldLabel": field_label(field) if field else str(label), "fieldType": "rating", "fieldId": (field or {}).get("id") or f"r_{str(label)[:20].replace(' ','_')}", "suggestedValue": int(max(1, min(5, val))), "confidence": "high" if isinstance(val, int) and 1 <= val <= 5 else "medium"})
            if "text" in parsed:
                for label, val in parsed["text"].items():
                    if isinstance(val, str) and len(val) > 5:
                        field = resolve_form_field(context or {}, str(label), "text") if intent == "fill_form" else None
                        if field and should_mark_needs_input(field):
                            continue
                        suggestions.append({"fieldLabel": field_label(field) if field else str(label), "fieldType": "text", "fieldId": (field or {}).get("id") or f"t_{str(label)[:20].replace(' ','_')}", "suggestedValue": val[:500], "confidence": "high"})
            if suggestions:
                return add_needs_input_fields(suggestions, context or {}) if intent == "fill_form" else suggestions
            # Flat JSON fallback
            if isinstance(parsed, dict):
                for key, val in parsed.items():
                    if isinstance(val, (int, float)):
                        field = resolve_form_field(context or {}, str(key), "rating") if intent == "fill_form" else None
                        suggestions.append({"fieldLabel": field_label(field) if field else key, "fieldType": "rating", "fieldId": (field or {}).get("id") or f"r_{str(key)[:20]}", "suggestedValue": int(max(1, min(5, val))), "confidence": "medium"})
                    elif isinstance(val, str):
                        field = resolve_form_field(context or {}, str(key), "text") if intent == "fill_form" else None
                        if field and should_mark_needs_input(field):
                            continue
                        suggestions.append({"fieldLabel": field_label(field) if field else key, "fieldType": "text", "fieldId": (field or {}).get("id") or f"t_{str(key)[:20]}", "suggestedValue": val[:500], "confidence": "medium"})
                if suggestions:
                    return add_needs_input_fields(suggestions, context or {}) if intent == "fill_form" else suggestions
        except (json.JSONDecodeError, TypeError, ValueError):
            continue

    # Strategy 2: Intent-specific fallback
    if intent == "summarize":
        bullets = [l.strip("- \u2022* \t") for l in raw.split("\n") if l.strip() and len(l.strip()) > 10]
        if not bullets:
            bullets = [raw.strip()[:300]]
        return [{"fieldLabel": "Summary", "fieldType": "text", "fieldId": "summary", "suggestedValue": "\n".join("\u2022 " + b for b in bullets[:3]), "confidence": "medium"}]

    if intent == "assist_page":
        bullets = [l.strip("- \u2022* \t") for l in raw.split("\n") if l.strip() and len(l.strip()) > 10]
        if not bullets:
            bullets = [raw.strip()[:500]]
        return [{"fieldLabel": "Page assistant", "fieldType": "text", "fieldId": "page_assist", "suggestedValue": "\n".join("\u2022 " + b for b in bullets[:5]), "confidence": "medium"}]

    if intent == "reply_chat":
        cleaned = raw.strip().strip('"').strip("'")
        for prefix in ["Reply:", "Response:", "Message:", "Sure! ", "Here's"]:
            if cleaned.lower().startswith(prefix.lower()):
                cleaned = cleaned[len(prefix):].strip()
        return [{"fieldLabel": "Suggested reply", "fieldType": "text", "fieldId": "reply", "suggestedValue": cleaned[:300], "confidence": "medium"}]

    if intent == "explain":
        return [{"fieldLabel": "Explanation", "fieldType": "text", "fieldId": "explanation", "suggestedValue": raw.strip()[:800], "confidence": "medium"}]

    if intent == "fill_form":
        return add_needs_input_fields([], context or {}) or [{"fieldLabel": "Form", "fieldType": "needs_input", "fieldId": "form_help", "suggestedValue": "Needs your input. Hush could not safely generate fillable answers.", "confidence": "low"}]

    # Strategy 3: Last resort
    return [{"fieldLabel": "Response", "fieldType": "text", "fieldId": "response", "suggestedValue": raw.strip()[:500], "confidence": "low"}]


def extract_json_substring(text: str) -> str | None:
    """Extract {...} JSON object from text that may have extra content."""
    if not text:
        return None
    start = text.find("{")
    if start == -1:
        return None
    depth = 0
    for i in range(start, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return text[start:i + 1]
    return None


async def handle(websocket, engine: HushEngine):
    async for message in websocket:
        start = time.time()
        try:
            req = json.loads(message)
        except:
            await websocket.send(json.dumps({"id":"?","suggestions":[],"timingMs":0,"ok":False,"error":"Invalid JSON"}))
            continue

        context = req.get("context", {})
        intent = req.get("intent", "summarize")
        prompt = build_prompt(context, intent)
        raw = engine.infer(prompt)
        ms = int((time.time() - start) * 1000)
        suggestions = parse_response(raw, intent, context)

        await websocket.send(json.dumps({
            "id": req.get("id", "?"),
            "suggestions": suggestions,
            "timingMs": ms,
            "ok": True,
        }))
        print(f"[Hush] {req.get('intent')} → {len(suggestions)} suggestions in {ms}ms")


async def main():
    try:
        from websockets.asyncio.server import serve
    except ImportError as e:
        print(f"Missing dependency: {e}")
        print("Run: pip install transformers torch accelerate websockets")
        sys.exit(1)

    print()
    print("=" * 55)
    print("   HUSH SIDECAR ENGINE  (Transformers Edition)")
    print("   Model: SmolLM2 360M Instruct")
    print("   On-Device AI · Zero Cloud")
    print("=" * 55)
    print()

    engine = HushEngine()
    engine.load()

    print(f"[Hush Engine] Listening on 127.0.0.1:9137 (localhost only)")
    print(f"[Hush Engine] Ready. Press Ctrl+C to stop.")
    print()

    async with serve(lambda ws: handle(ws, engine), host="127.0.0.1", port=9137):
        await asyncio.Future()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[Hush Engine] Shutting down.")
