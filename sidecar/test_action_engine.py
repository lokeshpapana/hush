import unittest
from action_engine import validate, prepare_result, generation_messages

def request(**kwargs):
    return {"type": "generate", "version": 1, "mode": "summary", "instruction": "Summarize this page.", "context": "Synthetic page.", **kwargs}

class TestLocalTaskProtocol(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(validate(request()), ("summary", "Summarize this page.", "Synthetic page."))
        self.assertEqual(validate(request(mode="draft_reply", context=""))[0], "draft_reply")
    def test_grounding(self):
        source = "The library opens at 9 AM and closes at 6 PM. It is closed on Sunday."
        text, method = prepare_result("summary", "The library has student activities.", source)
        self.assertEqual(method, "extractive_fallback")
        self.assertIn("Sunday", text)
        self.assertNotIn("activities", text)
        self.assertEqual(prepare_result("summary", source, source)[1], "local_model_extractive")
        self.assertEqual(prepare_result("draft_reply", "I can attend at 3 PM.", "")[1], "local_model")
    def test_chat_only(self):
        self.assertEqual(validate(request(mode="chat",context=""))[0],"chat")
        self.assertIn("Never claim to have performed an action",generation_messages("chat","Fill feedback","")[0]["content"])
        with self.assertRaises(ValueError): validate(request(mode="chat",context="Page secret"))
    def test_invalid(self):
        for invalid in [request(version=2),request(type="apply"),request(mode="send"),request(instruction=" "),request(instruction="x"*2001),request(context="x"*6001),request(context=[])]:
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValueError): validate(invalid)
if __name__ == "__main__":
    unittest.main()
