import json

from main_transformers import build_prompt, parse_response


def test_safe_form_mapping():
    context = {
        "title": "Feedback",
        "forms": [{
            "formTitle": "Course Feedback",
            "fields": [
                {"type": "text", "label": "Full name", "name": "name", "id": "name", "required": True},
                {"type": "text", "label": "Email", "name": "email", "id": "email", "required": True},
                {"type": "textarea", "label": "Feedback", "name": "feedback", "id": "feedback", "required": False},
                {"type": "rating", "label": "Teaching clarity", "name": "clarity", "id": "clarity", "required": False},
            ],
        }],
    }
    prompt = build_prompt(context, "fill_form")
    assert "Full name" in prompt and "must NOT be invented" in prompt
    raw = json.dumps({"ratings": {"Teaching clarity": 5}, "text": {"Feedback": "Clear lectures and useful examples."}})
    suggestions = parse_response(raw, "fill_form", context)
    assert any(s["fieldId"] == "feedback" and s["fieldType"] == "text" for s in suggestions)
    assert any(s["fieldId"] == "clarity" and s["fieldType"] == "rating" for s in suggestions)
    assert any(s["fieldId"] == "name" and s["fieldType"] == "needs_input" for s in suggestions)
    assert any(s["fieldId"] == "email" and s["fieldType"] == "needs_input" for s in suggestions)


def test_unknown_page_prompt():
    prompt = build_prompt({
        "title": "Dashboard",
        "url": "https://example.test",
        "visibleText": "Welcome. Upload a file or review recent reports.",
        "selectedText": None,
        "pageSignals": {"headings": ["Dashboard"], "buttons": ["Upload"], "links": ["Reports"], "inputs": ["Search"]},
    }, "assist_page")
    assert "ASSIST WITH THIS PAGE" in prompt
    assert "Upload" in prompt


if __name__ == "__main__":
    test_safe_form_mapping()
    test_unknown_page_prompt()
    print("prompt logic ok")
