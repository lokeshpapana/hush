"""Real loopback tests with mock process and source; no external requests/apps opened."""
import asyncio, json, tempfile, threading, time, unittest
from pathlib import Path
from unittest.mock import patch
from websockets.sync.client import connect
from websockets.exceptions import InvalidStatus
import action_engine
from action_engine import ResearchOnlyEngine, SharedEngine
from native_apps import NativeLauncher
from research import ResearchService
from shared_provider import SharedProviderClient, choose_provider
from test_shared_provider_protocol import Server, PAIRING, FIXTURE_ID, FIXTURE_ORIGIN
import httpx

def paired_engine():
    return SharedEngine(SharedProviderClient(choose_provider({"LLM_PROVIDER":"groq","GROQ_MODEL":"fixture","GROQ_API_KEY":"fixture-token"}), transport=httpx.MockTransport(lambda _: (_ for _ in ()).throw(AssertionError("No provider call")))))

class TestSprintProtocol(unittest.TestCase):
    def test_native_exact_origin_pair_and_reply(self):
        with tempfile.TemporaryDirectory() as d:
            directory=Path(d);(directory/"calc.exe").touch();starts=[]
            class Proc:pid=42
            def start(*args,**kw):starts.append((args,kw));return Proc()
            launcher=NativeLauncher(system_directory=lambda:directory,start=start)
            original=action_engine.serve_model
            # Inject a fake process launcher only in this local synthetic WebSocket harness.
            def launch_server(*args,**kw):
                return original(*args,**kw,native_launcher=launcher)
            with patch("test_shared_provider_protocol.serve_model",new=launch_server), Server(paired_engine()) as s:
                self.assertEqual(s.request()["nativeApps"]["apps"],["calculator","notepad"])
                payload={"type":"open_app","version":1,"app":"calculator","pairingCode":PAIRING,"consent":{"confirmed":True,"app":"calculator","localOnly":True}}
                for origin in (None,"https://ordinary.test","chrome-extension://"+"b"*32):
                    with self.assertRaises(InvalidStatus):
                        with connect(s.url,origin=origin): pass
                for wrong in ({**payload,"pairingCode":"wrong"},{**payload,"app":"cmd"},{**payload,"args":["/c"]},{**payload,"consent":None}):
                    self.assertFalse(s.request(wrong)["ok"])
                self.assertEqual(starts,[])
                self.assertEqual(s.request(payload),{"ok":True,"app":"calculator","status":"launch_requested","pid":42,"message":"Windows accepted the launch request; verify the visible app window."})
                self.assertEqual(len(starts),1)
            with Server(paired_engine()) as s:
                self.assertNotIn("nativeApps",s.request())
                self.assertFalse(s.request(payload)["ok"])

    def test_research_disconnect_cancels_remaining_tools(self):
        started=threading.Event();cancelled=threading.Event();calls=[]
        async def fetch(*args):
            calls.append(args);started.set()
            try: await asyncio.sleep(30)
            except asyncio.CancelledError: cancelled.set();raise
        service=ResearchService(fetch)
        with patch("action_engine.ResearchService",return_value=service), Server(paired_engine()) as s:
            payload={"type":"research","version":1,"query":"synthetic public fixture","sources":["wikipedia","crossref"],"pairingCode":PAIRING,"consent":{"confirmed":True,"query":"synthetic public fixture","sources":["wikipedia","crossref"],"publicOnly":True}}
            with connect(s.url,origin=FIXTURE_ORIGIN) as ws:
                ws.send(json.dumps({"type":"hello","version":1})); ws.recv()
                ws.send(json.dumps(payload));self.assertTrue(started.wait(3))
            self.assertTrue(cancelled.wait(3))
            for _ in range(20):
                if not service._busy: break
                time.sleep(.05)
            self.assertFalse(service._busy)
            self.assertEqual(len(calls),1)

if __name__=="__main__": unittest.main()
