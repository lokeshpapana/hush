"""Packaged TaskPanel Tier 1/2 acceptance against synthetic localhost only.

Runs the actual built Lite popup with a temporary test-only fixture host grant
(the headless harness cannot emulate a toolbar user gesture). It is not a
physical/topbar activation test. No external network, microphone, model, keys
or provider calls; ordinary new-tab navigation uses only the local fixture.
"""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import shutil
import threading
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
FORM="""<!doctype html><html><head><meta charset="utf-8"><title>Tier fixture</title></head><body>
<h1>Workshop registration</h1>
<form>
<label for="feedback">Feedback</label><textarea id="feedback">Previous</textarea>
<label for="subject">Subject</label><input id="subject" value="Old subject">
<label for="password">Password</label><input id="password" type="password" value="protected">
<label for="otp">OTP</label><input id="otp" autocomplete="one-time-code" value="123456">
<label for="a">Notes</label><textarea id="a"></textarea><label for="b">Notes</label><textarea id="b"></textarea>
<button id="submit">Submit</button>
</form>
<div style="height:1800px">Tall synthetic page</div><h2>Agenda</h2><details><summary>Inventory</summary><p>Fixture details</p></details><div style="height:1800px"></div>
<script>window.submits=0;document.querySelector("form").addEventListener("submit",e=>{e.preventDefault();window.submits++;});</script>
</body></html>"""
ARTICLE="""<!doctype html><html><head><meta charset="utf-8"><title>Tier destination</title></head><body><h1>Actual local destination</h1><p>Fixture only.</p></body></html>"""
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        data=(FORM if self.path.startswith("/form") else ARTICLE).encode()
        self.send_response(200);self.send_header("Content-Type","text/html; charset=utf-8");self.end_headers();self.wfile.write(data)
    def log_message(self,*args):pass
def task(popup,command):
    popup.locator("#hush-task-command").fill(command)
    popup.get_by_role("button",name="Do task",exact=True).click()
def run(executable=None,channel="chromium"):
    source=ROOT/"extension"/"dist-lite";assert source.is_dir(),"Build Lite first."
    server=ThreadingHTTPServer(("127.0.0.1",0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f"http://127.0.0.1:{server.server_port}"
    try:
        with tempfile.TemporaryDirectory(prefix="hush-tier12-browser-") as td,sync_playwright() as pw:
            work=Path(td);ext=work/"extension";shutil.copytree(source,ext)
            manifest_path=ext/"manifest.json";manifest=json.loads(manifest_path.read_text())
            assert set(manifest["permissions"])=={"activeTab","scripting"}
            assert manifest.get("host_permissions")==[]
            manifest["host_permissions"]=["http://127.0.0.1/*"]
            manifest_path.write_text(json.dumps(manifest))
            ctx=pw.chromium.launch_persistent_context(str(work/"profile"),channel=None if executable else channel,executable_path=executable,headless=True,
                args=["--disable-extensions-except="+str(ext),"--load-extension="+str(ext),"--disable-background-networking","--disable-component-update","--disable-sync","--no-first-run"])
            blocked=[];errors=[]
            def guard(route):
                parsed=urlsplit(route.request.url)
                if parsed.scheme in {"http","https"} and parsed.hostname!="127.0.0.1":
                    blocked.append(parsed.hostname);route.abort()
                else:route.continue_()
            ctx.route("**/*",guard)
            try:
                worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker",timeout=20000)
                extid=worker.evaluate("chrome.runtime.id")
                web=ctx.pages[0];popup=ctx.new_page();popup.on("pageerror",lambda e:errors.append(str(e)))
                popup.add_init_script("""window.__tierSockets=0;
                    window.WebSocket=class {constructor(){window.__tierSockets++;throw Error('No model socket permitted in fixture');}};""")
                popup.goto("chrome-extension://"+extid+"/"+manifest["action"]["default_popup"])
                popup.set_default_timeout(15000);web.goto(url+"/form");web.bring_to_front()
                expect(popup.get_by_role("heading",name="Let’s get things done.")).to_be_visible()
                task(popup,"Answer the questions in this form with exact answers:\nFeedback: Useful, exact feedback.\nSubject: Workshop note")
                card=popup.get_by_label("Form question review")
                expect(card).to_be_visible()
                assert card.locator("textarea").count()==2,"Ambiguous/protected fields should not be editable"
                expect(card.get_by_label("Feedback",exact=False)).to_have_value("Useful, exact feedback.")
                expect(card.get_by_label("Subject",exact=False)).to_have_value("Workshop note")
                assert web.locator("#feedback").input_value()=="Previous" and web.locator("#subject").input_value()=="Old subject"
                card.get_by_role("button",name="Review exact answers").click()
                expect(popup.get_by_role("heading",name="Review edits")).to_be_visible()
                assert web.locator("#feedback").input_value()=="Previous"
                popup.get_by_role("button",name="Apply reviewed edits").click()
                expect(web.locator("#feedback")).to_have_value("Useful, exact feedback.")
                expect(web.locator("#subject")).to_have_value("Workshop note")
                assert web.evaluate("window.submits")==0 and web.locator("#password").input_value()=="protected" and web.locator("#otp").input_value()=="123456"
                popup.get_by_role("button",name="Undo last edit").click();expect(web.locator("#feedback")).to_have_value("Previous")
                task(popup,"Register me for the workshop using my details")
                card=popup.get_by_label("Profile registration review");expect(card).to_contain_text("Manual handoff")
                expect(card).to_contain_text("Saved-profile review is not available in this edition")
                card.get_by_role("button",name="Cancel").click()
                task(popup,"Search the web for battery optimization and give me a summary")
                card=popup.get_by_label("Public research approval");expect(card).to_contain_text("limited public evidence")
                card.get_by_role("button",name="Cancel research").click()
                task(popup,"Search for C++ & Unicode नमस्ते")
                card=popup.get_by_label("Browser navigation review");expect(card).to_contain_text("C++ & Unicode नमस्ते");expect(card).to_contain_text("google.com/search?q=")
                card.get_by_role("button",name="Cancel").click()
                task(popup,"Open Calculator")
                card=popup.get_by_label("Local app launch approval");expect(card).to_contain_text("optional paired Windows companion")
                card.get_by_role("button",name="Cancel").click()
                task(popup,"Summarize this page")
                card=popup.get_by_label("Local page evidence");expect(card).to_contain_text("no model or network call")
                card.get_by_role("button",name="Close reply").click()
                task(popup,"Scroll down one screen")
                card=popup.get_by_label("Reviewed guide action");expect(card).to_be_visible()
                assert web.evaluate("scrollY")==0
                card.get_by_role("button",name="Run reviewed step").click()
                expect(popup.get_by_role("status")).to_contain_text("Verified 1 reviewed guide step")
                assert web.evaluate("scrollY")>0
                task(popup,"Open "+url+"/article")
                card=popup.get_by_label("Browser navigation review");expect(card).to_be_visible()
                before=len(ctx.pages)
                with ctx.expect_page(timeout=15000) as event:
                    card.get_by_role("button",name="Open reviewed tab").click()
                opened=event.value;opened.wait_for_url(url+"/article");expect(opened.get_by_role("heading",name="Actual local destination")).to_be_visible()
                expect(popup.get_by_label("Navigation receipt")).to_contain_text("no document load or source retrieval verified")
                assert len(ctx.pages)==before+1
                opened.close();web.bring_to_front()
                task(popup,"Open "+url+"/article")
                expect(popup.get_by_label("Browser navigation review")).to_be_visible()
                other=ctx.new_page();other.goto(url+"/other");other.bring_to_front();before=len(ctx.pages)
                popup.get_by_role("button",name="Open reviewed tab").click()
                expect(popup.get_by_role("alert")).to_contain_text("changed")
                assert len(ctx.pages)==before
                other.close();web.bring_to_front()
                assert popup.evaluate("window.__tierSockets")==0 and not blocked and not errors,(blocked,errors)
                print("PASS packaged TaskPanel: exact form answers/readback/undo, registration handoff, search/research distinction, native launcher pending, reviewed guide, actual local tab creation, stale refusal; zero model or external network.")
            finally:ctx.close()
    finally:server.shutdown();server.server_close()
if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser-executable")
    parser.add_argument("--browser-channel",default="chromium")
    args=parser.parse_args();run(args.browser_executable,args.browser_channel)
