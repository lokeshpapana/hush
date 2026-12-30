import unittest
import json
import httpx
from provider_router import Router, build_routes, resolve_routes
from shared_provider import SharedProviderError
from test_shared_provider_protocol import Server, PAIRING

CONFIG = {"GROQ_API_KEY": "synthetic-groq-token", "GROQ_MODEL": "openai/gpt-oss-20b",
          "CLOUDFLARE_ACCOUNT_ID": "a"*32, "CLOUDFLARE_API_TOKEN": "synthetic-cf-token",
          "CLOUDFLARE_MODEL": "@cf/meta/llama-3.1-8b-instruct"}
ENV = {"NVIDIA_API_KEY": "synthetic-nv-token", "NVIDIA_MODEL": "nvidia/nemotron-3.5-super-vl-120b-a12b",
       "HUSH_FREE_NVIDIA_MODEL": "nvidia/nemotron-3.5-super-vl-120b-a12b", "HUSH_FREE_GROQ_MODEL": "openai/gpt-oss-20b",
       "HUSH_FREE_CLOUDFLARE_MODEL": "@cf/meta/llama-3.1-8b-instruct"}
ORDER = "nvidia,groq,cloudflare"
MSG = [{"role":"user","content":"Synthetic fixture"}]

class RouterTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.routes = build_routes(CONFIG, ORDER, ENV)

    def test_configuration(self):
        self.assertEqual([s.name for s in self.routes], ORDER.split(","))
        self.assertNotIn("synthetic", repr(self.routes))
        self.assertNotIn("synthetic", json.dumps(Router(self.routes).descriptor()))
        complex_routes = build_routes(CONFIG, "cloudflare,groq,nvidia", {**ENV,"NVIDIA_MODEL":"nvidia/nemotron-3.5-super-vl-120b-a12b","HUSH_FREE_NVIDIA_MODEL":"nvidia/nemotron-3.5-super-vl-120b-a12b"})
        planned = Router(complex_routes).route_list()
        self.assertEqual([r["provider"] for r in resolve_routes(planned,"Research a topic")], ["nvidia","cloudflare","groq"])
        self.assertEqual([r["provider"] for r in resolve_routes(planned,"Write a draft")], ["groq","cloudflare","nvidia"])
        self.assertTrue(all(s.timeout <= 15 and s.max_tokens <= 384 for s in self.routes))
        for order in ("auto","ollama","groq,groq", "groq,nvidia,cloudflare,grok"):
            with self.assertRaises(SharedProviderError): build_routes(CONFIG,order,ENV)
        for env in ({**ENV,"HUSH_FREE_NVIDIA_MODEL":""}, {**ENV,"NVIDIA_MODEL":"bad"}):
            with self.assertRaises(SharedProviderError): build_routes(CONFIG,ORDER,env)

    def test_unicode_route_parity(self):
        from pathlib import Path
        cases = json.loads((Path(__file__).resolve().parents[1] / "test-fixtures" / "provider-route-unicode.json").read_text(encoding="utf-8"))
        router = Router(self.routes)
        for case in cases:
            with self.subTest(instruction=case["instruction"]):
                instruction = case["instruction"]
                routes = resolve_routes(router.route_list(), instruction)
                self.assertEqual(routes[0]["provider"], case["first"])
                router.check_scope({"consent":{"routes":routes,"freeOnly":True,"instruction":instruction,"context":""}}, instruction, "")

    def test_scope(self):
        router=Router(self.routes)
        consent = {"routes":resolve_routes(router.route_list(),"Explain"),"freeOnly":True,"instruction":"Explain","context":"Synthetic source"}
        router.check_scope({"consent":consent},"Explain","Synthetic source")
        for grant in ({**consent,"freeOnly":False}, {**consent,"routes":consent["routes"][::-1]}, {**consent,"context":"changed"}, {**consent,"instruction":"changed"}):
            with self.assertRaises(SharedProviderError): router.check_scope({"consent":grant},"Explain","Synthetic source")
        for sensitive in ("Enter password", "Use this API key", "synthetic-nv-token", "one-time code 123456"):
            with self.assertRaises(SharedProviderError): router.check_scope({"consent":{**consent,"instruction":sensitive}},sensitive,"Synthetic source")

    def test_real_loopback_protocol(self):
        calls=[]
        def fixture(req):
            calls.append(str(req.url))
            return httpx.Response(429) if len(calls)==1 else httpx.Response(200,json={"choices":[{"message":{"content":"Draft."}}]})
        engine=Router(self.routes,transport=httpx.MockTransport(fixture))
        with Server(engine) as server:
            hello=server.request()
            self.assertEqual(hello["routes"],engine.route_list())
            self.assertEqual(calls,[])
            instruction="Simple task"
            context="Synthetic page."
            payload={"type":"generate","version":1,"mode":"answer","instruction":instruction,"context":context,"pairingCode":PAIRING}
            grant={"confirmed":True,"provider":hello["provider"],"model":hello["model"],"includePageContext":True,"freeOnly":True,
                   "instruction":instruction,"context":context,"routes":resolve_routes(hello["routes"],instruction)}
            for rejected in (payload,{**payload,"consent":{**grant,"routes":hello["routes"]}}, {**payload,"consent":{**grant,"context":""}}, {**payload,"consent":grant,"pairingCode":"wrong"}):
                self.assertFalse(server.request(rejected)["ok"])
            self.assertEqual(calls,[])
            receipt=server.request({**payload,"consent":grant})
            self.assertTrue(receipt["ok"])
            self.assertEqual(receipt["provider"],"cloudflare")
            self.assertEqual([r["provider"] for r in receipt["attemptedProviders"]],["groq","cloudflare"])
            self.assertEqual(len(calls),2)

    async def test_ordered_transient_switch(self):
        calls=[]
        def fixture(req):
            calls.append(str(req.url))
            if len(calls)==1:
                self.assertEqual(req.headers["Authorization"],"Bearer synthetic-nv-token")
                body=json.loads(req.content)
                self.assertEqual(body["reasoning_effort"],"low")
                self.assertEqual(body["max_tokens"],384)
                self.assertFalse(body["stream"])
                return httpx.Response(429, text="private provider detail")
            if len(calls)==2:
                self.assertEqual(req.headers["Authorization"],"Bearer synthetic-groq-token")
                return httpx.Response(503)
            self.assertEqual(req.headers["Authorization"],"Bearer synthetic-cf-token")
            return httpx.Response(200,json={"choices":[{"message":{"content":"A draft."}}]})
        result, spec, attempted = await Router(self.routes,transport=httpx.MockTransport(fixture)).chat(MSG)
        self.assertEqual(result,"A draft.")
        self.assertEqual(spec.name,"cloudflare")
        self.assertEqual([r["provider"] for r in attempted],ORDER.split(","))
        self.assertEqual(calls,["https://integrate.api.nvidia.com/v1/chat/completions",
                               "https://api.groq.com/openai/v1/chat/completions",
                               "https://api.cloudflare.com/client/v4/accounts/"+"a"*32+"/ai/v1/chat/completions"])

    async def test_lightning_request_and_route(self):
        model = "nvidia/nemotron-3.5-lightning-30b-a3b"
        routes = build_routes(CONFIG,ORDER,{**ENV,"NVIDIA_MODEL":model,"HUSH_FREE_NVIDIA_MODEL":model})
        def fixture(req):
            body=json.loads(req.content)
            self.assertEqual(body["model"],model)
            self.assertEqual(body["reasoning_budget"],64)
            self.assertFalse(body["stream"])
            self.assertEqual(req.headers["Accept"],"application/json")
            return httpx.Response(200,json={"choices":[{"message":{"content":"Draft."}}]})
        router=Router(routes,transport=httpx.MockTransport(fixture))
        self.assertEqual([r["provider"] for r in resolve_routes(router.route_list(),"Write draft")],["groq","nvidia","cloudflare"])
        self.assertEqual([r["provider"] for r in resolve_routes(router.route_list(),"Research a topic")],["groq","cloudflare","nvidia"])
        self.assertEqual((await router.chat(MSG))[1].model,model)

    async def test_nontransient_never_switches(self):
        for response in (httpx.Response(401),httpx.Response(402),httpx.Response(403),httpx.Response(404),httpx.Response(302),httpx.Response(200,text="not json"),
                         httpx.Response(200,json={"choices":[{"message":{"tool_calls":[{}],"content":"draft"}}]}),
                         httpx.Response(200,json={"choices":[{"message":{"content":"synthetic-cf-token"}}]})):
            calls=[]
            def fixture(req):
                calls.append(req)
                return response
            with self.assertRaises(SharedProviderError) as err:
                await Router(self.routes,transport=httpx.MockTransport(fixture)).chat(MSG)
            self.assertEqual(len(calls),1)
            self.assertNotIn("synthetic",str(err.exception))

    async def test_caps_and_no_unapproved_destination(self):
        calls=[]
        def fixture(req):
            calls.append(req)
            return httpx.Response(429)
        router = Router(self.routes[:2], transport=httpx.MockTransport(fixture))
        for _ in range(4):
            with self.assertRaises(SharedProviderError): await router.chat(MSG)
        self.assertEqual(len(calls),6)
        self.assertTrue(all("cloudflare.com" not in str(r.url) for r in calls))

if __name__ == "__main__":
    unittest.main()
