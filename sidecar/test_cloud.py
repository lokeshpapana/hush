import asyncio
import json
import os
import unittest

os.environ["HUSH_API_KEY"] = "test-key"
os.environ["HUSH_API_URL"] = "http://127.0.0.1:11434/v1"
os.environ["HUSH_REQUIRE_CONSENT"] = "1"

import cloud


class FakeWebSocket:
    def __init__(self, requests):
        self.requests = iter(json.dumps(request) for request in requests)
        self.responses = []

    def __aiter__(self):
        return self

    async def __anext__(self):
        try:
            return next(self.requests)
        except StopIteration:
            raise StopAsyncIteration

    async def send(self, response):
        self.responses.append(json.loads(response))


class CloudConsentTests(unittest.TestCase):
    def test_api_environment_uses_documented_hush_names(self):
        self.assertEqual(cloud.API_KEY, "test-key")
        self.assertEqual(cloud.BASE_URL, "http://127.0.0.1:11434/v1")

    def test_form_prompt_and_suggestions_preserve_safe_real_field_ids(self):
        context = {
            "forms": [{
                "formTitle": "Course feedback",
                "fields": [
                    {"type": "textarea", "label": "Feedback", "name": "course_feedback", "id": "feedback-box"},
                    {"type": "text", "label": "Name", "name": "student_name", "id": "student-name"},
                ],
            }],
        }
        prompt = cloud.build_prompt(context, "fill_form")
        self.assertIn("Feedback (textarea, id:feedback-box)", prompt)
        self.assertNotIn("student-name", prompt)

        suggestions = cloud.parse(
            '{"text":{"Feedback":"Useful and clear."}}',
            "fill_form",
            context,
        )
        self.assertEqual(suggestions[0]["fieldId"], "feedback-box")
        self.assertEqual(suggestions[0]["suggestedValue"], "Useful and clear.")
        raw_list_suggestions = cloud.parse(
            '[{"fieldLabel":"Name","fieldType":"text","fieldId":"student-name","suggestedValue":"Made up"},'
            '{"fieldLabel":"Feedback","fieldType":"text","fieldId":"wrong-id","suggestedValue":"Useful."}]',
            "fill_form",
            context,
        )
        self.assertEqual(len(raw_list_suggestions), 1)
        self.assertEqual(raw_list_suggestions[0]["fieldId"], "feedback-box")
        self.assertEqual(cloud.parse("not json", "fill_form", context), [])

    def test_cloud_request_waits_for_explicit_consent(self):
        websocket = FakeWebSocket([
            {"id": "request-1", "intent": "summarize", "context": {"visibleText": "Private text"}},
        ])
        asyncio.run(cloud.handle(websocket))
        self.assertEqual(len(websocket.responses), 1)
        self.assertFalse(websocket.responses[0]["ok"])
        self.assertTrue(websocket.responses[0]["needsConsent"])
        self.assertEqual(websocket.responses[0]["id"], "request-1")

    def test_consent_unlocks_only_the_current_connection(self):
        websocket = FakeWebSocket([
            {"id": "consent-1", "type": "CONSENT", "granted": True},
            {"id": "request-2", "intent": "summarize", "context": {"visibleText": "Public text"}},
        ])
        original_call_api = cloud.call_api

        async def fake_call_api(_prompt):
            return "• First point\n• Second point\n• Third point"

        cloud.call_api = fake_call_api
        try:
            asyncio.run(cloud.handle(websocket))
        finally:
            cloud.call_api = original_call_api

        self.assertEqual(websocket.responses[0]["id"], "consent-1")
        self.assertTrue(websocket.responses[0]["consent"])
        self.assertTrue(websocket.responses[1]["ok"])
        self.assertEqual(websocket.responses[1]["id"], "request-2")

        new_connection = FakeWebSocket([
            {"id": "request-4", "intent": "summarize", "context": {"visibleText": "Text"}},
        ])
        asyncio.run(cloud.handle(new_connection))
        self.assertTrue(new_connection.responses[0]["needsConsent"])

    def test_api_failure_is_reported_as_failure(self):
        websocket = FakeWebSocket([
            {"id": "consent-1", "type": "CONSENT", "granted": True},
            {"id": "request-3", "intent": "summarize", "context": {"visibleText": "Text"}},
        ])
        original_call_api = cloud.call_api

        async def failing_call_api(_prompt):
            raise RuntimeError("API unavailable")

        cloud.call_api = failing_call_api
        try:
            asyncio.run(cloud.handle(websocket))
        finally:
            cloud.call_api = original_call_api

        self.assertFalse(websocket.responses[1]["ok"])
        self.assertEqual(websocket.responses[1]["error"], "API unavailable")


if __name__ == "__main__":
    unittest.main()
