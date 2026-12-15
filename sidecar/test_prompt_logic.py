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


def test_lite_form_suggestions_use_real_field_ids():
    from lite import build_prompt as build_lite_prompt, parse_response as parse_lite_response

    context = {
        "title": "Feedback",
        "forms": [{
            "formTitle": "Course feedback",
            "fields": [
                {"type": "text", "label": "Name", "name": "student_name", "id": "student-name"},
                {"type": "textarea", "label": "Feedback", "name": "course_feedback", "id": "feedback-box"},
                {"type": "rating", "label": "Teaching clarity", "name": "clarity", "id": "clarity-stars"},
            ],
        }],
    }
    prompt = build_lite_prompt(context, "fill_form")
    assert "Feedback (textarea, id:feedback-box)" in prompt
    assert "Name (text" not in prompt

    suggestions = parse_lite_response(
        '{"ratings":{"Teaching clarity":5},"text":{"Feedback":"Clear and engaging."}}',
        "fill_form",
        context,
    )
    assert any(s["fieldId"] == "feedback-box" for s in suggestions)
    assert any(s["fieldId"] == "clarity-stars" for s in suggestions)
    assert any(s["fieldId"] == "student-name" and s["fieldType"] == "needs_input" for s in suggestions)
    assert all(s["fieldType"] != "text" or s["fieldId"] != "student-name" for s in suggestions)

    list_suggestions = parse_lite_response(
        '[{"fieldLabel":"Name","fieldType":"text","fieldId":"student-name","suggestedValue":"Made up"},'
        '{"fieldLabel":"Feedback","fieldType":"text","fieldId":"wrong-id","suggestedValue":"Helpful."}]',
        "fill_form",
        context,
    )
    assert any(s["fieldId"] == "feedback-box" and s["suggestedValue"] == "Helpful." for s in list_suggestions)
    assert all(s["fieldId"] != "student-name" or s["fieldType"] == "needs_input" for s in list_suggestions)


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
    test_lite_form_suggestions_use_real_field_ids()
    test_unknown_page_prompt()
    print("prompt logic ok")
