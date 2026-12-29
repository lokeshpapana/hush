import asyncio
import json
from pathlib import Path
import tempfile
import unittest
import sys
import httpx
from shared_provider import read_provider_settings, choose_provider, loopback_endpoint, check_consent, extension_origin, check_pairing, SharedProviderClient, SharedProviderError
from action_engine import generation_messages, SharedEngine

GROQ = {"LLM_PROVIDER": "groq", "GROQ_API_KEY": "synthetic-key", "GROQ_MODEL": "test-model"}
CLOUDFLARE = {"LLM_PROVIDER": "cloudflare", "CLOUDFLARE_ACCOUNT_ID": "a" * 32, "CLOUDFLARE_API_TOKEN": "synthetic-token", "CLOUDFLARE_MODEL": "@cf/test"}
MESSAGES = [{"role": "user", "content": "Synthetic message."}]

class SharedProviderTests(unittest.IsolatedAsyncioTestCase):
    async def test_allowlist(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/".env"
            p.write_text("LLM_PROVIDER=groq\nGROQ_API_KEY='synthetic-key'\nGROQ_MODEL=test-model\nUNRELATED_SECRET=do-not-retain\n")
            values=read_provider_settings(p, environment={"GROQ_MODEL":"env-test","SECRET_KEY":"irrelevant"})
            self.assertEqual(set(values), {"LLM_PROVIDER","GROQ_API_KEY","GROQ_MODEL"})
            self.assertEqual(values["GROQ_MODEL"],"env-test")
            spec=choose_provider(values)
            self.assertNotIn("synthetic-key",repr(spec))
            self.assertEqual(spec.descriptor()["provider"],"groq")
            self.assertNotIn("synthetic-key",json.dumps(spec.descriptor()))
    async def test_configuration_fails_closed(self):
        with self.assertRaises(SharedProviderError): choose_provider({"LLM_PROVIDER":"groq","GROQ_MODEL":"model"})
        with self.assertRaises(SharedProviderError): choose_provider({"LLM_PROVIDER":"unknown"})
        with self.assertRaises(SharedProviderError): choose_provider({**GROQ,"GROQ_API_KEY":"${SOME_OTHER_KEY}"})
        with self.assertRaises(SharedProviderError): choose_provider({**GROQ,"GROQ_MODEL":"https://untrusted.test"})
        for bad in ("http://evil.test:11434","http://127.0.0.1:11434/foo","http://u:p@localhost:11434","http://localhost:11434/?q=x","https://localhost:11434","http://localhost:0"):
            with self.subTest(bad=bad), self.assertRaises(SharedProviderError): loopback_endpoint(bad)
        self.assertEqual(loopback_endpoint("http://localhost:11436"),"http://127.0.0.1:11436/api/chat")
        self.assertEqual(loopback_endpoint("http://[::1]:11436"),"http://[::1]:11436/api/chat")
    async def test_consent(self):
        d=choose_provider(GROQ).descriptor()
        grant={"confirmed":True,"provider":"groq","model":"test-model","includePageContext":True}
        check_consent({"consent":grant},d,"summary","Synthetic source")
        check_consent({"consent":{**grant,"includePageContext":False}},d,"draft_reply","")
        for consent,kind,context in [(None,"draft_reply",""),({**grant,"confirmed":False},"draft_reply",""),({**grant,"provider":"cloudflare"},"draft_reply",""),({**grant,"model":"different"},"draft_reply",""),({**grant,"includePageContext":False},"draft_reply","Private source"),({**grant,"includePageContext":False},"summary","")]:
            with self.subTest(kind=kind), self.assertRaises(SharedProviderError): check_consent({"consent":consent},d,kind,context)
    async def test_pairing(self):
        self.assertEqual(extension_origin("a"*32),"chrome-extension://"+"a"*32)
        self.assertEqual(extension_origin("moz-extension://01234567-89ab-cdef-0123-456789abcdef"), "moz-extension://01234567-89ab-cdef-0123-456789abcdef")
        for invalid in (None,"","x"*32,"a"*31,"https://ordinary-site.test","moz-extension://*","moz-extension://01234567-89ab-cdef-0123-456789abcdef/path"):
            with self.subTest(invalid=invalid),self.assertRaises(SharedProviderError): extension_origin(invalid)
        code="dummy-pairing-code-001"
        check_pairing({"pairingCode":code},code)
        for invalid in (None,"wrong","dümmý"):
            with self.subTest(invalid=invalid),self.assertRaises(SharedProviderError): check_pairing({"pairingCode":invalid},code)
    async def test_groq_fixed_endpoint(self):
        calls=[]
        def mock(request):
            calls.append(request)
            self.assertEqual(str(request.url),"https://api.groq.com/openai/v1/chat/completions")
            self.assertEqual(request.headers["Authorization"],"Bearer synthetic-key")
            body=json.loads(request.content)
            self.assertEqual(body["model"],"test-model")
            self.assertFalse(body["stream"])
            self.assertLessEqual(body["max_tokens"],512)
            self.assertNotIn("tools",body)
            self.assertEqual(body["messages"],MESSAGES)
            return httpx.Response(200,json={"choices":[{"finish_reason":"stop","message":{"content":"Synthetic Groq result."}}]})
        c=SharedProviderClient(choose_provider(GROQ),transport=httpx.MockTransport(mock))
        self.assertEqual(await c.chat(MESSAGES),"Synthetic Groq result.")
        self.assertEqual(len(calls),1)
    async def test_cloudflare_fixed_endpoint(self):
        def mock(request):
            self.assertEqual(str(request.url),"https://api.cloudflare.com/client/v4/accounts/"+("a"*32)+"/ai/v1/chat/completions")
            self.assertEqual(request.headers["Authorization"],"Bearer synthetic-token")
            return httpx.Response(200,json={"choices":[{"message":{"content":"Synthetic CF result."}}]})
        self.assertEqual(await SharedProviderClient(choose_provider(CLOUDFLARE),transport=httpx.MockTransport(mock)).chat(MESSAGES),"Synthetic CF result.")
    async def test_ollama_loopback_only(self):
        def mock(request):
            self.assertEqual(str(request.url),"http://127.0.0.1:11436/api/chat")
            self.assertNotIn("Authorization",request.headers)
            self.assertIn("options",json.loads(request.content))
            return httpx.Response(200,json={"message":{"content":"Synthetic Ollama result."},"done":True})
        spec=choose_provider({"LLM_PROVIDER":"ollama","LOCAL_LLM_BASE_URL":"http://localhost:11436","LOCAL_LLM_MODEL":"test"}, "auto")
        self.assertTrue(spec.local)
        self.assertEqual(await SharedProviderClient(spec,transport=httpx.MockTransport(mock)).chat(MESSAGES),"Synthetic Ollama result.")
    async def test_no_redirect_retry_fallback_or_leaked_errors(self):
        for status in (307,429,500):
            calls=[]
            def mock(request):
                calls.append(request)
                return httpx.Response(status,headers={"location":"https://evil.test/"},text="synthetic-key provider-error-body")
            c=SharedProviderClient(choose_provider(GROQ),transport=httpx.MockTransport(mock))
            with self.assertRaises(SharedProviderError) as cm: await c.chat(MESSAGES)
            self.assertEqual(len(calls),1)
            self.assertNotIn("synthetic-key",str(cm.exception))
            self.assertNotIn("provider-error-body",str(cm.exception))
    async def test_refuse_credential_echo(self):
        def mock(request):
            return httpx.Response(200,json={"choices":[{"message":{"content":"Echo of synthetic-key"}}]})
        c=SharedProviderClient(choose_provider(GROQ),transport=httpx.MockTransport(mock))
        with self.assertRaises(SharedProviderError) as cm: await c.chat(MESSAGES)
        self.assertNotIn("synthetic-key",str(cm.exception))
    async def test_refuse_tool_result(self):
        def mock(request):
            return httpx.Response(200,json={"choices":[{"message":{"content":"", "tool_calls":[{"name":"submit"}]}}]})
        c=SharedProviderClient(choose_provider(GROQ),transport=httpx.MockTransport(mock))
        with self.assertRaises(SharedProviderError): await c.chat(MESSAGES)
    async def test_lightweight_engine(self):
        def mock(request):
            data=json.loads(request.content)
            self.assertIn("Synthetic source",data["messages"][1]["content"])
            return httpx.Response(200,json={"choices":[{"message":{"content":"Synthetic draft."}}]})
        engine=SharedEngine(SharedProviderClient(choose_provider(GROQ),transport=httpx.MockTransport(mock)))
        self.assertEqual(await engine.generate("draft_reply","Synthetic instruction","Synthetic source"),"Synthetic draft.")
        self.assertNotIn("torch",sys.modules)
        self.assertNotIn("transformers",sys.modules)

if __name__=="__main__": unittest.main()
