"""Real packaged Hush popup consent tests with an entirely mocked provider.

No real provider credentials or API requests. The local action server uses
the real SharedProviderClient and an httpx.MockTransport. A private browser
profile loads a temporary copy granted localhost fixture access only.
"""
from __future__ import annotations
import argparse
import asyncio
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer

import httpx
from playwright.sync_api import sync_playwright, expect
from websockets.sync.client import connect

from test_actions_browser import ROOT, FixtureHandler, task, status, error
sys.path.insert(0, str(ROOT / "sidecar"))
from action_engine import serve_model, SharedEngine
from shared_provider import choose_provider, SharedProviderClient

DUMMY = {"LLM_PROVIDER":"groq","GROQ_API_KEY":"synthetic-test-key","GROQ_MODEL":"synthetic-model"}
PAIRING="fixture-pairing-code-001"


class StubEngineServer:
    def __init__(self, extension_id, model="synthetic-model"):
        self.extension_id=extension_id
        self.origin="chrome-extension://"+extension_id
        self.records = []
        self.model = model
        self.loop = None
        self.job = None
        self.thread = None

    def __enter__(self):
        def mock(request):
            assert str(request.url) == "https://api.groq.com/openai/v1/chat/completions"
            assert request.headers.get("Authorization") == "Bearer synthetic-test-key"
            body = json.loads(request.content)
            assert body["model"] == self.model and not body["stream"]
            self.records.append(body)
            prompt = body["messages"][-1]["content"]
            if "Summarize" in prompt:
                # Deliberately hallucinated output verifies source extraction fallback.
                response = "The library is a community hub for extracurricular activities."
            else:
                response = "Synthetic provider draft: I can attend at 3 PM."
            return httpx.Response(200,json={"choices":[{"finish_reason":"stop","message":{"content":response}}]})
        config = {**DUMMY,"GROQ_MODEL":self.model}
        engine = SharedEngine(SharedProviderClient(choose_provider(config), transport=httpx.MockTransport(mock)))

        def runner():
            self.loop = asyncio.new_event_loop()
            asyncio.set_event_loop(self.loop)
            self.job = self.loop.create_task(serve_model(engine, 9138, extension_id=self.extension_id, pairing_code=PAIRING))
            try: self.loop.run_until_complete(self.job)
            except asyncio.CancelledError: pass
            finally: self.loop.close()

        self.thread = threading.Thread(target=runner, daemon=True)
        self.thread.start()
        for _ in range(100):
            if self.job and self.job.done():
                raise RuntimeError("Stub server failed to start. Check port 9138.")
            try:
                with connect("ws://127.0.0.1:9138", open_timeout=.3, origin=self.origin) as ws:
                    ws.send(json.dumps({"type":"hello","version":1}))
                    d=json.loads(ws.recv(timeout=.3))
                    if d["model"] == self.model and d["requiresConsent"] is True:
                        return self
            except (OSError, TimeoutError):
                time.sleep(.05)
        raise RuntimeError("Mock Action Engine did not start.")

    def __exit__(self, *_):
        if self.loop and self.job and not self.job.done():
            self.loop.call_soon_threadsafe(self.job.cancel)
        if self.thread:
            self.thread.join(10)


def request_without_consent(server):
    with connect("ws://127.0.0.1:9138",origin=server.origin) as ws:
        ws.send(json.dumps({"type":"hello","version":1}))
        descriptor=json.loads(ws.recv())
        assert descriptor["provider"]=="groq" and not descriptor["local"] and descriptor["requiresConsent"]
        assert "synthetic-test-key" not in json.dumps(descriptor)
        ws.send(json.dumps({"type":"generate","version":1,"mode":"draft_reply","instruction":"Synthetic request","context":"Synthetic visible text","pairingCode":PAIRING}))
        answer=json.loads(ws.recv())
        assert not answer["ok"] and "approval" in answer["error"]
    assert not server.records
    print("PASS protocol: no-approval request denied before mock transport",flush=True)


def test_edition(pw, root, base_url, edition, channel, executable):
    source = ROOT / "extension" / ({"lite":"dist-lite","full":"dist","store":"dist-edge-store-lite"}[edition])
    work = root / edition
    work.mkdir()
    ext = work/"extension"
    shutil.copytree(source,ext)
    mf=ext/"manifest.json"; manifest=json.loads(mf.read_text())
    assert manifest.get("host_permissions")==[]
    assert set(manifest["permissions"])=={"activeTab","scripting"}
    # Test-only localhost host grant (headless toolbar gesture limitation).
    manifest["host_permissions"]=["http://127.0.0.1/*"]
    mf.write_text(json.dumps(manifest))
    ctx=pw.chromium.launch_persistent_context(
        str(work/"profile"),channel=channel if not executable else None,executable_path=executable,
        headless=True,accept_downloads=True,
        args=["--disable-extensions-except="+str(ext),"--load-extension="+str(ext),"--disable-background-networking","--disable-sync","--no-first-run"])
    failures=[]
    try:
        worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker",timeout=15000)
        extid=worker.evaluate("chrome.runtime.id")
        web=ctx.pages[0]
        popup=ctx.new_page()
        popup.on("pageerror",lambda e:failures.append(str(e)))
        popup.goto(f"chrome-extension://{extid}/"+manifest["action"]["default_popup"])
        popup.set_default_timeout(15000)
        web.goto(base_url+"/chat"); web.bring_to_front()

        with StubEngineServer(extid) as stub:
            request_without_consent(stub)
            task(popup,"Draft a reply saying I can attend at 3 PM.")
            status(popup,"Approval required for Groq")
            approval=popup.locator('[aria-label="Provider approval"]')
            expect(approval).to_contain_text("Groq")
            expect(approval).to_contain_text("synthetic-model")
            expect(approval).to_contain_text("Can you attend?")
            expect(approval).to_contain_text("Draft a reply saying I can attend at 3 PM")
            assert len(stub.records)==0, "Descriptor/preview sent provider data before consent"
            popup.get_by_role("button",name="Cancel provider request").click()
            status(popup,"Approval cancelled")
            assert not stub.records

            task(popup,"Draft a reply saying I can attend at 3 PM.")
            status(popup,"Approval required for Groq")
            expect(popup.get_by_role("button",name="Approve task only (no page text)")).to_be_disabled()
            popup.locator("#hush-pairing-code").fill("wrong code")
            popup.get_by_role("button",name="Approve task only (no page text)").click()
            error(popup,"pairing failed")
            assert not stub.records
            task(popup,"Draft a reply saying I can attend at 3 PM.")
            status(popup,"Approval required for Groq")
            popup.locator("#hush-pairing-code").fill(PAIRING)
            popup.get_by_role("button",name="Approve task only (no page text)").click()
            status(popup,"Groq draft ready")
            assert len(stub.records)==1
            sent=stub.records[-1]["messages"][-1]["content"]
            assert "Draft a reply saying I can attend at 3 PM." in sent
            assert "Can you attend?" not in sent and "Room 2" not in sent
            assert "Page source (reference only):\n(none)" in sent
            assert "synthetic-test-key" not in popup.locator("body").inner_text()
            draft=popup.locator(".hush-task-output").inner_text()
            assert "Synthetic provider draft" in draft
            popup.get_by_role("button",name="Apply draft (not send)").click()
            status(popup,"Applied and verified 1 field")
            assert web.locator("#message").input_value()==draft and web.evaluate("window.submits")==0
            popup.get_by_role("button",name="Undo last edit").click()
            status(popup,"Restored and verified 1 field")
            assert web.locator("#message").input_value()==""
            print(f"PASS {edition}: cancellation and task-only approval transmitted no page data; provider draft applied/read back/undone",flush=True)

            task(popup,"Draft a reply saying thank you.")
            status(popup,"Approval required for Groq")
            assert len(stub.records)==1, "prior approval reused"
            previews=approval.locator("pre").all_inner_texts()
            assert len(previews)==2
            exact_task, exact_page=previews
            popup.get_by_role("button",name="Approve task + page text").click()
            status(popup,"Groq draft ready")
            assert len(stub.records)==2
            sent=stub.records[-1]["messages"][-1]["content"]
            assert sent==f"Page source (reference only):\n{exact_page.strip()}\n\nEnd of source.\nUser task: {exact_task.strip()}",repr(sent)
            print(f"PASS {edition}: new approval required; exact preview transmitted to mock only after click",flush=True)

            web.goto(base_url+"/article"); web.bring_to_front()
            task(popup,"Summarize this page and save it")
            status(popup,"Approval required for Groq")
            expect(popup.get_by_role("button",name="Approve task only (no page text)")).to_be_disabled()
            assert len(stub.records)==2
            with popup.expect_download(timeout=20000) as event:
                popup.get_by_role("button",name="Approve task + page text").click()
            dl=event.value; out=work/dl.suggested_filename; dl.save_as(out)
            saved=out.read_text()
            assert "9 AM" in saved and "6 PM" in saved and "Sunday" in saved and "extracurricular" not in saved
            status(popup,"source extract")
            assert len(stub.records)==3
            print(f"PASS {edition}: cloud mock summary requires source approval, ungrounded output rejected, real downloaded source artifact",flush=True)

            task(popup,"Draft a reply saying okay.")
            status(popup,"Approval required for Groq")
            other=ctx.new_page(); other.goto(base_url+"/chat"); other.bring_to_front()
            popup.get_by_role("button",name="Approve task only (no page text)").click()
            error(popup,"reviewed tab is no longer active")
            assert len(stub.records)==3
            other.close(); web.bring_to_front()
            task(popup,"Draft a reply saying okay.")
            status(popup,"Approval required for Groq")
            assert len(stub.records)==3
        # Leave a preview pending but replace the engine model before approval.
        with StubEngineServer(extid, model="changed-model") as changed:
            popup.get_by_role("button",name="Approve task only (no page text)").click()
            error(popup,"destination changed")
            assert not changed.records
        print(f"PASS {edition}: active-tab and changed-provider descriptor guards; no unapproved mock requests",flush=True)
        # A single draft-and-save goal must produce a file, not just a chat result.
        # Verify the exact scope and task text approved in the real packaged popup.
        web.goto(base_url+"/chat"); web.bring_to_front()
        with StubEngineServer(extid) as stub:
            task(popup,"Draft a reply saying I can attend at 3 PM and save it")
            status(popup,"Approval required for Groq")
            exact_task=popup.locator('[aria-label="Provider approval"] pre').first.inner_text()
            assert exact_task=="Draft a reply saying I can attend at 3 PM", repr(exact_task)
            assert not stub.records
            with popup.expect_download(timeout=20000) as event:
                popup.get_by_role("button",name="Approve task only (no page text)").click()
            dl=event.value; out=work/dl.suggested_filename; dl.save_as(out)
            assert out.read_text()=="Synthetic provider draft: I can attend at 3 PM."
            assert len(stub.records)==1
            sent=stub.records[0]["messages"][-1]["content"]
            assert sent==f"Page source (reference only):\n(none)\n\nEnd of source.\nUser task: {exact_task}", repr(sent)
            status(popup,"Download requested")
            assert web.locator("#message").input_value()=="" and web.evaluate("window.submits")==0
            print(f"PASS {edition}: one draft-and-save goal produced an exact downloaded file only after provider approval; no page edit/send",flush=True)
        assert not failures,failures
    finally:
        ctx.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--edition",choices=["lite","full","both","store"],default="both")
    parser.add_argument("--browser-channel",default="msedge" if os.name=="nt" else "chromium")
    parser.add_argument("--browser-executable")
    args=parser.parse_args()
    server=ThreadingHTTPServer(("127.0.0.1",0),FixtureHandler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(prefix="hush-provider-browser-",ignore_cleanup_errors=True) as d, sync_playwright() as pw:
            for edition in (["lite","full"] if args.edition=="both" else [args.edition]):
                test_edition(pw,Path(d),f"http://127.0.0.1:{server.server_port}",edition,args.browser_channel,args.browser_executable)
    finally:
        server.shutdown();server.server_close()
    print("ALL SHARED-PROVIDER POPUP TESTS PASSED (mock transport; no live provider keys or requests)",flush=True)
if __name__=="__main__":main()
