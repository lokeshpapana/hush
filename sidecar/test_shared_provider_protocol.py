"""Loopback protocol tests: real action server and synthetic transport, no keys/network."""
import asyncio
import json
import socket
import threading
import time
import unittest

import httpx
from websockets.sync.client import connect
from websockets.exceptions import InvalidStatus

from action_engine import serve_model, SharedEngine, LocalEngine
from shared_provider import SharedProviderClient, choose_provider


FIXTURE_ID='a'*32
FIXTURE_ORIGIN='chrome-extension://'+FIXTURE_ID
PAIRING='fixture-pairing-code-001'

class Server:
    def __init__(self, engine, extension_id=FIXTURE_ID):
        self.engine=engine
        self.extension_id=extension_id
        self.origin=extension_id if extension_id.startswith("moz-extension://") else "chrome-extension://"+extension_id
        self.shared=engine.descriptor()['mode']=='shared'
        with socket.socket() as probe:
            probe.bind(("127.0.0.1",0))
            self.port=probe.getsockname()[1]
        self.loop=None; self.job=None

    def __enter__(self):
        def run():
            self.loop=asyncio.new_event_loop()
            asyncio.set_event_loop(self.loop)
            self.job=self.loop.create_task(serve_model(self.engine,self.port,extension_id=self.extension_id if self.shared else None,pairing_code=PAIRING if self.shared else None))
            try: self.loop.run_until_complete(self.job)
            except asyncio.CancelledError: pass
            finally: self.loop.close()
        self.thread=threading.Thread(target=run,daemon=True); self.thread.start()
        for _ in range(100):
            try:
                with connect(self.url,open_timeout=.3,origin=self.origin if self.shared else None) as ws:
                    ws.send(json.dumps({"type":"hello","version":1}))
                    descriptor=json.loads(ws.recv(timeout=.3))
                    if descriptor.get("ready"): return self
            except (OSError,TimeoutError): time.sleep(.04)
        raise RuntimeError("Synthetic action server failed to start.")

    @property
    def url(self): return f"ws://127.0.0.1:{self.port}"

    def request(self, payload=None):
        with connect(self.url,origin=self.origin if self.shared else None) as ws:
            ws.send(json.dumps({"type":"hello","version":1}))
            hello=json.loads(ws.recv())
            if payload is None: return hello
            ws.send(json.dumps(payload))
            return json.loads(ws.recv())

    def __exit__(self,*args):
        if self.loop and self.job and not self.job.done(): self.loop.call_soon_threadsafe(self.job.cancel)
        self.thread.join(10)


class TestSharedProtocol(unittest.TestCase):
    def test_descriptor_and_per_request_scopes(self):
        calls=[]
        def mock(request):
            body=json.loads(request.content); calls.append(body)
            self.assertEqual(request.headers["Authorization"],"Bearer dummy")
            self.assertEqual(str(request.url),"https://api.groq.com/openai/v1/chat/completions")
            return httpx.Response(200,json={"choices":[{"finish_reason":"stop","message":{"content":"Synthetic draft."}}]})
        config={"LLM_PROVIDER":"groq","GROQ_MODEL":"mock-model","GROQ_API_KEY":"dummy"}
        engine=SharedEngine(SharedProviderClient(choose_provider(config),transport=httpx.MockTransport(mock)))
        payload={"type":"generate","version":1,"mode":"draft_reply","instruction":"Synthetic task","context":"Private fixture text","pairingCode":PAIRING}
        consent={"confirmed":True,"provider":"groq","model":"mock-model","includePageContext":True}
        with Server(engine) as server:
            hello=server.request()
            self.assertEqual(hello["provider"],"groq")
            self.assertTrue(hello["requiresConsent"])
            self.assertNotIn("dummy",json.dumps(hello))
            self.assertEqual(len(calls),0)
            for origin in (None,'https://ordinary-site.test','chrome-extension://'+'b'*32):
                with self.assertRaises(InvalidStatus):
                    with connect(server.url,origin=origin): pass
            for rejected in [{**payload,'pairingCode':None,'consent':consent},{**payload,'pairingCode':'wrong','consent':consent},payload,{**payload,"consent":{**consent,"provider":"cloudflare"}},{**payload,"consent":{**consent,"includePageContext":False}}]:
                result=server.request(rejected)
                self.assertFalse(result["ok"])
                self.assertEqual(len(calls),0)
            result=server.request({**payload,"context":"","consent":{**consent,"includePageContext":False}})
            self.assertTrue(result["ok"]); self.assertEqual(result["method"],"shared_provider")
            self.assertNotIn("Private fixture",calls[-1]["messages"][-1]["content"])
            self.assertIn("Synthetic task",calls[-1]["messages"][-1]["content"])
            self.assertEqual(len(calls),1)
            # Previous approval does not authorize the next request.
            self.assertFalse(server.request(payload)["ok"])
            self.assertEqual(len(calls),1)
            result=server.request({**payload,"consent":consent})
            self.assertTrue(result["ok"])
            self.assertIn("Private fixture text",calls[-1]["messages"][-1]["content"])
            self.assertEqual(len(calls),2)
            with self.assertRaises(InvalidStatus):
                with connect(server.url,origin="https://ordinary-site.test"): pass

    def test_total_deadline_closes_stream_and_releases_generation_lock(self):
        closed = threading.Event()
        cancelled = threading.Event()
        calls = []
        class SlowBody(httpx.AsyncByteStream):
            async def __aiter__(self):
                try:
                    while True:
                        await asyncio.sleep(.025)
                        yield b" "
                finally:
                    cancelled.set()
            async def aclose(self):
                closed.set()
        def mock(request):
            calls.append(request)
            if len(calls) == 1:
                return httpx.Response(200, stream=SlowBody())
            return httpx.Response(200, json={"choices":[{"message":{"content":"Second result."}}]})
        from dataclasses import replace
        spec=replace(choose_provider({"LLM_PROVIDER":"groq","GROQ_MODEL":"mock-model","GROQ_API_KEY":"dummy"}), timeout=.15)
        engine = SharedEngine(SharedProviderClient(spec, transport=httpx.MockTransport(mock)))
        payload={"type":"generate","version":1,"mode":"draft_reply","instruction":"Synthetic task","context":"","pairingCode":PAIRING,"consent":{"confirmed":True,"provider":"groq","model":"mock-model","includePageContext":False}}
        with Server(engine) as server:
            start=time.monotonic()
            result=server.request(payload)
            self.assertFalse(result["ok"])
            self.assertIn("total request deadline",result["error"])
            self.assertLess(time.monotonic()-start,1.0)
            self.assertTrue(cancelled.is_set())
            self.assertTrue(closed.is_set())
            result=server.request(payload)
            self.assertTrue(result["ok"])
            self.assertEqual(result["text"],"Second result.")
            self.assertEqual(len(calls),2)

    def test_chat_only_scope(self):
        calls=[]
        def mock(request):
            calls.append(json.loads(request.content))
            return httpx.Response(200,json={"choices":[{"message":{"content":"Chat reply."}}]})
        engine=SharedEngine(SharedProviderClient(choose_provider({"LLM_PROVIDER":"groq","GROQ_MODEL":"fixture","GROQ_API_KEY":"dummy"}),transport=httpx.MockTransport(mock)))
        consent={"confirmed":True,"provider":"groq","model":"fixture","includePageContext":False}
        payload={"type":"generate","version":1,"mode":"chat","instruction":"Fill feedback with Hello","context":"","pairingCode":PAIRING,"consent":consent}
        with Server(engine) as server:
            for bad in [{**payload,"consent":None},{**payload,"context":"Secret page","consent":{**consent,"includePageContext":True}},{**payload,"consent":{**consent,"includePageContext":True}}]:
                self.assertFalse(server.request(bad)["ok"])
            self.assertEqual(calls,[])
            self.assertTrue(server.request(payload)["ok"])
            self.assertEqual(len(calls),1)
            self.assertIn("Page source (reference only):\n(none)",calls[0]["messages"][1]["content"])
            self.assertIn("Fill feedback with Hello",calls[0]["messages"][1]["content"])
            self.assertIn("Never claim to have performed an action",calls[0]["messages"][0]["content"])

    def test_firefox_exact_uuid_binding(self):
        calls=[]
        def mock(request):
            calls.append(request)
            return httpx.Response(200,json={"choices":[{"message":{"content":"Synthetic reply."}}]})
        spec=choose_provider({"LLM_PROVIDER":"groq","GROQ_MODEL":"mock-model","GROQ_API_KEY":"dummy"})
        engine=SharedEngine(SharedProviderClient(spec,transport=httpx.MockTransport(mock)))
        origin="moz-extension://01234567-89ab-cdef-0123-456789abcdef"
        with Server(engine,origin) as server:
            self.assertEqual(server.request()["provider"],"groq")
            for other in (None, FIXTURE_ORIGIN, "moz-extension://01234567-89ab-cdef-0123-456789abcdea"):
                with self.assertRaises(InvalidStatus):
                    with connect(server.url,origin=other): pass
            self.assertEqual(calls,[])
            result=server.request({"type":"generate","version":1,"mode":"draft_reply","instruction":"Synthetic task","context":"","pairingCode":PAIRING,"consent":{"confirmed":True,"provider":"groq","model":"mock-model","includePageContext":False}})
            self.assertTrue(result["ok"]); self.assertEqual(len(calls),1)

    def test_shared_summary_grounding(self):
        def mock(request):
            return httpx.Response(200,json={"choices":[{"message":{"content":"The library is a community resource for students."}}]})
        spec=choose_provider({"LLM_PROVIDER":"groq","GROQ_MODEL":"mock-model","GROQ_API_KEY":"dummy"})
        engine=SharedEngine(SharedProviderClient(spec,transport=httpx.MockTransport(mock)))
        source="The library opens at 9 AM and closes at 6 PM. It is closed on Sunday."
        with Server(engine) as server:
            r=server.request({"type":"generate","version":1,"mode":"summary","instruction":"Summarize this page","context":source,"pairingCode":PAIRING,"consent":{"confirmed":True,"provider":"groq","model":"mock-model","includePageContext":True}})
            self.assertTrue(r["ok"]); self.assertEqual(r["method"],"extractive_fallback")
            self.assertIn("Sunday",r["text"]);self.assertNotIn("students",r["text"])

    def test_offline_protocol(self):
        # No local weights on this cloud machine; test the actual local descriptor
        # and routing with a labeled synthetic generation (real offline model
        # was tested separately on the PC).
        engine=LocalEngine("full")
        engine.generate=lambda mode,instruction,context:"Offline synthetic result"
        with Server(engine) as server:
            hello=server.request()
            self.assertTrue(hello["local"]);self.assertFalse(hello["requiresConsent"])
            r=server.request({"type":"generate","version":1,"mode":"draft_reply","instruction":"Synthetic request","context":"Synthetic context"})
            self.assertTrue(r["ok"]);self.assertEqual(r["method"],"local_model");self.assertEqual(r["text"],"Offline synthetic result")

if __name__=="__main__":unittest.main()
