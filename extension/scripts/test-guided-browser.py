"""Package-level Chromium fixture acceptance. No model, user site or credentials."""
from __future__ import annotations
import argparse
import json
import shutil
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
HTML="""<!doctype html><meta charset=utf-8><title>Guide fixture</title>
<h1>Overview</h1>
<details id="details"><summary>Details</summary><p>Opened section.</p></details>
<div role="tablist"><button role="tab" type="button" id="tab" aria-controls="tabPanel" aria-selected="false">Inventory</button></div>
<div id="tabPanel">Inventory panel</div>
<form id="form"><label for="feedback">Feedback</label><textarea id="feedback">Old</textarea>
<label for="password">Password</label><input type="password" id="password" value="protected"/>
<label for="otp">Verification code</label><input type="text" id="otp" value="protected"/>
<button id="submit">Submit</button><button type="button" aria-expanded="false" aria-controls="inside">Inside form</button>
<div id="inside">Form control</div>
</form>
<button id="arbitrary" type="button">Ordinary button</button>
<button id="buy" type="button" aria-expanded="false" aria-controls="tabPanel">Buy</button>
<details><summary>Duplicate</summary></details><details><summary>Duplicate</summary></details>
<details id="stale"><summary>Stale</summary></details>
<details id="hidden" style="display:none"><summary>Hidden details</summary></details>
<div style="height:1500px">Long page</div>
<script>
window.submits=0;window.arbitrary=0;window.buys=0;
document.querySelector('#form').addEventListener('submit',e=>{e.preventDefault();window.submits++});
document.querySelector('#arbitrary').onclick=()=>window.arbitrary++;
document.querySelector('#buy').onclick=()=>window.buys++;
document.querySelector('#tab').onclick=e=>e.currentTarget.setAttribute('aria-selected','true');
</script>"""
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200);self.send_header("Content-Type","text/html; charset=utf-8");self.end_headers()
        self.wfile.write(HTML.encode())
    def log_message(self,*args):pass

def run(exe,edition):
    if edition == "store-next":
        raise RuntimeError("Store-next now requires a real toolbar-activated visible side panel. A headless extension tab is not that surface. See HUSH_SIDEPANEL_REVIEW_20261230.md; use Lite/Full for the existing DOM guide fixture.")
    server=ThreadingHTTPServer(("127.0.0.1",0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(prefix="hush-guide-") as td, sync_playwright() as pw:
            root=Path(td)
            ext=root/"extension"
            shutil.copytree(ROOT/{"lite":"dist-lite","full":"dist","store-next":"dist-edge-store-next"}[edition],ext)
            manifest=json.loads((ext/"manifest.json").read_text())
            assert set(manifest["permissions"])=={"activeTab","scripting"}
            assert manifest.get("host_permissions")==[]
            manifest["host_permissions"]=["http://127.0.0.1/*"] # test-only stand-in for toolbar gesture
            (ext/"manifest.json").write_text(json.dumps(manifest))
            ctx=pw.chromium.launch_persistent_context(str(root/"profile"),executable_path=exe,headless=True,
                args=["--disable-extensions-except="+str(ext),"--load-extension="+str(ext),
                      "--disable-background-networking","--disable-component-update","--disable-sync","--no-first-run"])
            errors=[]
            try:
                worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker",timeout=20000)
                eid=worker.evaluate("chrome.runtime.id")
                web=ctx.pages[0]; popup=ctx.new_page()
                popup.on("pageerror",lambda e:errors.append(str(e)))
                popup.goto("chrome-extension://"+eid+"/"+manifest["action"]["default_popup"])
                url=f"http://127.0.0.1:{server.server_port}/"
                web.goto(url);web.bring_to_front()
                if edition == "store-next":
                    assert manifest["version"] == "1.1.0"
                    expect(popup.get_by_role("button",name="Start listening session")).to_be_visible()
                    expect(popup.get_by_role("button",name="Suggestions",exact=True)).to_have_count(0)
                    # Store packet keeps Tasks edit/undo across mode switch.
                    popup.get_by_role("button",name="Type a task").click()
                    popup.locator("#hush-task-command").fill("Fill Feedback with Store receipt")
                    popup.get_by_role("button",name="Do task").click()
                    popup.get_by_role("button",name="Apply reviewed edits").click()
                    expect(web.locator("#feedback")).to_have_value("Store receipt")
                    popup.get_by_role("button",name="Silent",exact=True).click()
                    expect(popup.locator("#hush-chat-message")).to_be_visible()
                    expect(popup.get_by_role("button",name="Start listening session")).to_have_count(0)
                    expect(popup.get_by_role("button",name="Read response aloud")).to_have_count(0)
                    popup.get_by_role("button",name="Back to Tasks").click()
                    popup.get_by_role("button",name="Undo last edit").click()
                    expect(web.locator("#feedback")).to_have_value("Old")
                    print("PASS store-next voice-first layout, Tasks edit, text-only silent mode, mode-switch undo")
                    support=popup.evaluate("() => {const C=globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition;return {constructor:!!C,available:typeof C?.available==='function',processLocally:!!C&&'processLocally' in C.prototype};}")
                    print("Actual browser local speech feature detection:",support)
                def open_guide():
                    if edition == "store-next":
                        popup.get_by_role("button",name="Settings").click()
                        popup.get_by_role("button",name="Guide & queues").click()
                    else:
                        popup.get_by_role("button",name="Guide",exact=True).click()
                def open_tasks():
                    popup.get_by_role("button",name="Back to Tasks" if edition == "store-next" else "Tasks",exact=True).click()
                def task_fill(text):
                    if edition == "store-next":
                        popup.get_by_role("button",name="Type a task").click()
                    popup.locator("#hush-task-command").fill("Fill Feedback with " + text)
                    popup.get_by_role("button",name="Do task").click()
                    popup.get_by_role("button",name="Apply reviewed edits").click()
                    expect(web.locator("#feedback")).to_have_value(text)
                # latest Guide receipt replaces older Tasks receipt, in both shell implementations
                task_fill("Prior task")
                open_guide()
                popup.locator("#hush-guide-steps").fill("Fill Feedback with Latest guide")
                popup.get_by_role("button",name="Review steps").click()
                popup.get_by_role("button",name="Run reviewed step").click()
                expect(web.locator("#feedback")).to_have_value("Latest guide")
                expect(popup.get_by_role("status")).to_contain_text("Finished 1 reviewed steps")
                open_tasks()
                popup.get_by_role("button",name="Undo last edit").click()
                expect(web.locator("#feedback")).to_have_value("Prior task")
                expect(popup.get_by_role("button",name="Undo last edit")).to_have_count(0)
                # Reverse direction: Guide may undo latest Tasks edit after mode switch.
                task_fill("Latest task")
                open_guide()
                popup.get_by_role("button",name="Undo latest text edit").click()
                expect(web.locator("#feedback")).to_have_value("Prior task")
                expect(popup.get_by_role("button",name="Undo latest text edit")).to_have_count(0)
                web.goto(url);web.bring_to_front()
                print("PASS shared latest-only undo across Tasks and Guide both directions")
                expect(popup.get_by_role("heading",name="Take it step by step")).to_be_visible()
                def start(steps):
                    popup.locator("#hush-guide-steps").fill(steps)
                    popup.get_by_role("button",name="Review steps").click()
                def review(n):
                    expect(popup.get_by_role("heading",name=f"Step {n} of 5")).to_be_visible(timeout=10000)
                def execute():
                    popup.get_by_role("button",name="Run reviewed step").click()
                def alert(text):
                    expect(popup.get_by_role("alert")).to_contain_text(text,timeout=10000)
                start("Point to Overview\nClick Details\nClick Inventory\nFill Feedback with New reviewed text\nScroll down")
                review(1)
                expect(web.locator("[data-hush-guide-cursor]")).to_have_count(1)
                assert not web.locator("#details").evaluate("el=>el.open")
                execute();review(2)
                # Preview and highlighting do not click.
                assert not web.locator("#details").evaluate("el=>el.open")
                execute();review(3)
                assert web.locator("#details").evaluate("el=>el.open")
                assert web.locator("#tab").get_attribute("aria-selected")=="false"
                execute();review(4)
                assert web.locator("#tab").get_attribute("aria-selected")=="true"
                assert web.locator("#feedback").input_value()=="Old"
                execute();review(5)
                assert web.locator("#feedback").input_value()=="New reviewed text"
                execute()
                expect(popup.get_by_role("status")).to_contain_text("Finished 5 reviewed steps")
                assert web.evaluate("window.scrollY")>0
                assert web.evaluate("window.submits+window.arbitrary+window.buys")==0
                popup.get_by_role("button",name="Undo latest text edit").click()
                expect(popup.get_by_role("status")).to_contain_text("restored")
                assert web.locator("#feedback").input_value()=="Old"
                for step in ["Click Submit","Click Ordinary button","Click Inside form","Click Buy","Click Duplicate","Click Hidden details","Fill Password with blocked","Fill Verification code with blocked"]:
                    start(step);expect(popup.get_by_role("alert")).to_be_visible()
                assert web.evaluate("window.submits+window.arbitrary+window.buys")==0
                assert web.locator("#password").input_value()==web.locator("#otp").input_value()=="protected"
                # Staleness, tab/document switch and cancellation.
                start("Click Stale")
                expect(popup.get_by_role("heading",name="Step 1 of 1")).to_be_visible()
                web.locator("#stale").evaluate("el=>el.open=true")
                execute();alert("reviewed control changed")
                assert web.locator("#stale").evaluate("el=>el.open")
                start("Point to Overview")
                expect(popup.get_by_role("heading",name="Step 1 of 1")).to_be_visible()
                popup.get_by_role("button",name="Stop sequence").click()
                expect(popup.get_by_role("status")).to_contain_text("cancelled")
                expect(web.locator("[data-hush-guide-cursor]")).to_have_count(0)
                start("Fill Feedback with Changed document")
                expect(popup.get_by_role("heading",name="Step 1 of 1")).to_be_visible()
                web.goto(url+"?new=1");web.bring_to_front()
                execute();expect(popup.get_by_role("alert")).to_be_visible()
                assert web.locator("#feedback").input_value()=="Old"
                assert not errors, errors
                print(f"PASS {edition}: five reviewed browser steps, cursor, readback, undo, eight refusals, stale state and navigation; zero submits/purchases/arbitrary clicks")
            finally:ctx.close()
    finally:server.shutdown();server.server_close()

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--browser-executable",default="/usr/bin/chromium");p.add_argument("--edition",default="lite",choices=["lite","full","store-next"])
    args=p.parse_args();run(args.browser_executable,args.edition)
