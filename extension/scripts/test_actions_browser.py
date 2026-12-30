"""Integration test for both built Hush popups against an isolated localhost site.

The temporary unpacked-extension copy adds ONLY localhost host permission:
programmatic headless popup opening does not simulate a toolbar user gesture
that grants activeTab. Production manifests are asserted unchanged in scope.
Use --with-model to start the real offline cached 360M engine, no mock model.
"""
from __future__ import annotations
import argparse
import csv
import io
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
FORM = """
<form id="task-form">
<label for="feedback">Feedback</label><textarea id="feedback">Previous</textarea>
<label for="subject">Subject</label><input id="subject" type="text" value="Old subject">
<label for="password">Password</label><input id="password" type="password" value="protected">
<label for="secret">Secret token</label><input id="secret" type="text" value="protected">
<label for="email">Email</label><input id="email" type="email" value="fixture@example.test">
<label for="readonly">Read only</label><input id="readonly" type="text" readonly value="protected">
<label for="hidden" hidden>Hidden</label><input id="hidden" type="text" hidden value="protected">
<label for="note-a">Notes</label><textarea id="note-a"></textarea>
<label for="note-b">Notes</label><textarea id="note-b"></textarea>
<button id="submit">Submit</button>
</form>
<script>
window.submits = 0;
window.editEvents = 0;
document.querySelector("form").addEventListener("submit", e => {e.preventDefault(); window.submits++;});
document.querySelector("form").addEventListener("input", () => window.editEvents++);
</script>
"""
TABLE = """
<table><caption>Inventory</caption>
<thead><tr><th>Item</th><th>Quantity</th></tr></thead>
<tbody><tr><td>Widget, "special"</td><td>7</td></tr><tr><td>=2+2</td><td>9</td></tr></tbody></table>
"""
TABLE2 = """
<table><caption>Prices</caption><tr><th>Name</th><th>Price</th></tr><tr><td>Book</td><td>15</td></tr></table>
"""
ARTICLE = """
<article><h1>Synthetic library</h1>
<p>The synthetic library opens at 9 AM and closes at 6 PM. It is closed on Sunday.</p></article>
"""
CHAT = """
<div class="message">Meeting at 3 PM in Room 2. Can you attend?</div>
<form><label for="message">Message</label><textarea id="message"></textarea>
<button>Send</button></form><script>window.submits=0;document.querySelector("form").addEventListener("submit", e=>{e.preventDefault();window.submits++});</script>
"""


class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        content = {
            "/form": FORM, "/table": TABLE, "/tables": TABLE + TABLE2,
            "/article": ARTICLE, "/chat": CHAT,
        }.get(path, "<p>Other synthetic page.</p>")
        html = "<!doctype html><html><head><meta charset='utf-8'><title>Hush Fixture</title></head><body><main>" + content + "</main></body></html>"
        self.send_response(200)
        self.send_header("Content-Type", "text/html;charset=utf-8")
        self.end_headers()
        self.wfile.write(html.encode())

    def log_message(self, *args):
        pass


def task(popup, command):
    popup.locator("#hush-task-command").fill(command)
    popup.get_by_role("button", name="Do task", exact=True).click()


def status(popup, text, timeout=15000):
    expect(popup.get_by_role("status")).to_contain_text(text, timeout=timeout)


def error(popup, text):
    expect(popup.get_by_role("alert")).to_contain_text(text, timeout=15000)


def start_model(temp: Path):
    # Never stop an existing user's process: this test owns only its child PID.
    try:
        with socket.create_connection(("127.0.0.1", 9138), timeout=1):
            raise RuntimeError("Port 9138 is already in use; stop your Action Engine before running --with-model.")
    except OSError:
        pass
    log = temp / "action-model.log"
    with log.open("wb") as out:
        proc = subprocess.Popen(
            [sys.executable, "-B", str(ROOT / "sidecar/action_engine.py")],
            stdout=out, stderr=subprocess.STDOUT,
            cwd=ROOT, creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
    try:
        for _ in range(240):
            text = log.read_text(encoding="utf-8", errors="replace")
            if "Action Engine READY" in text:
                return proc
            if proc.poll() is not None:
                raise RuntimeError(text[-1200:])
            time.sleep(.5)
        raise RuntimeError("Cached model did not become ready within 120 seconds.")
    except Exception:
        proc.terminate()
        proc.wait(timeout=15)
        raise


def verify_origin_rejection():
    from websockets.sync.client import connect
    from websockets.exceptions import InvalidStatus
    try:
        with connect("ws://127.0.0.1:9138", origin="https://untrusted.example.test"):
            raise AssertionError("Ordinary web origin unexpectedly accepted")
    except InvalidStatus:
        print("PASS local model refuses ordinary web origin", flush=True)


def test_edition(pw, base_url, edition, with_model, channel, root, browser_executable=None, screenshot_dir=None):
    source = ROOT / "extension" / ({"lite":"dist-lite","full":"dist","store":"dist-edge-store-lite"}[edition])
    assert source.is_dir(), f"Build {edition} first."
    work = root / edition
    work.mkdir()
    extension = work / "extension"
    shutil.copytree(source, extension)
    manifest_path = extension / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert set(manifest["permissions"]) == {"activeTab", "scripting"}
    assert manifest.get("host_permissions") == [], "Production build must retain activeTab-only access."
    # Headless action.openPopup() does not grant activeTab. This test-only copy
    # grants fixture access while running the same packaged JS/HTML entry point.
    manifest["host_permissions"] = ["http://127.0.0.1/*"]
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    ctx = pw.chromium.launch_persistent_context(
        str(work / "profile"), channel=channel if not browser_executable else None, executable_path=browser_executable, headless=True, accept_downloads=True,
        args=["--disable-extensions-except=" + str(extension), "--load-extension=" + str(extension),
              "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"],
    )
    errors = []
    try:
        worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=20000)
        extid = worker.evaluate("chrome.runtime.id")
        web = ctx.pages[0]
        popup = ctx.new_page()
        popup.on("pageerror", lambda exc: errors.append(str(exc)))
        popup.goto(f"chrome-extension://{extid}/" + manifest["action"]["default_popup"])
        popup.set_default_timeout(15000)
        web.goto(base_url + "/form"); web.bring_to_front()
        expect(popup.get_by_role("heading", name="What should Hush do?" if edition == "store" else "Let’s get things done.")).to_be_visible()
        if edition != "store":
            # Browser-local voice is explicitly mocked, no real microphone or network speech.
            popup.evaluate("""() => {
              class FakeSpeech {
                static async available(options) {
                  if (options.processLocally !== true) throw new Error('Not local');
                  return 'available';
                }
                get processLocally() { return this.local; }
                set processLocally(value) { this.local = value; }
                start() { if (!this.local) throw new Error('Not local'); this.onaudiostart?.(); }
                stop() { this.onresult?.({resultIndex: 0, results: [{isFinal: true, 0: {transcript: 'Fill Feedback with Voice fixture'}}]}); this.onend?.(); }
                abort() {}
              }
              Object.defineProperty(window, 'SpeechRecognition', {value: FakeSpeech, configurable:true});
            }""")
            assert "rgba" in popup.locator(".hush-dev-shell").evaluate("(node) => getComputedStyle(node).backgroundColor")
            popup.bring_to_front()
            popup.get_by_role("button", name="Dictate one task").click()
            popup.get_by_role("button", name="Stop dictation").click()
            expect(popup.locator("#hush-task-command")).to_have_value("Fill Feedback with Voice fixture")
            assert web.locator("#feedback").input_value() == "Previous"
            assert web.evaluate("window.editEvents") == 0
            popup.get_by_role("button", name="Start listening session").click()
            expect(popup.get_by_text("Mic session active")).to_be_visible()
            popup.get_by_role("button", name="Stop listening").click()
            expect(popup.locator("#hush-task-command")).to_have_value("Fill Feedback with Voice fixture")
            popup.get_by_role("button", name="Silent chat").click()
            assert popup.get_by_role("button", name="Dictate one task").count() == 0
            expect(popup.get_by_role("heading", name="Chat without actions")).to_be_visible()
            popup.get_by_role("button", name="Tasks", exact=True).click()
            expect(popup.locator("#hush-task-command")).to_have_value("")
            web.bring_to_front()
            print("PASS packaged development glass UI, local transcript-only mocked voice, listening session and silent mode", flush=True)
        else:
            assert popup.get_by_role("button", name="Dictate one task").count() == 0
            assert popup.get_by_role("button", name="Silent chat").count() == 0
        task(popup, 'Fill Feedback with "Clear and practical examples"; set Subject to Workshop note')
        status(popup, "Ready to edit 2 fields")
        if screenshot_dir:
            popup.set_viewport_size({"width": 640, "height": 480})
            popup.screenshot(path=str(screenshot_dir / f"{edition}-review.png"))
        assert web.locator("#feedback").input_value() == "Previous"
        assert web.locator("#subject").input_value() == "Old subject"
        popup.get_by_role("button", name="Apply reviewed edits").click()
        status(popup, "Applied and verified 2 fields")
        if screenshot_dir:
            popup.screenshot(path=str(screenshot_dir / f"{edition}-receipt.png"))
        assert web.locator("#feedback").input_value() == "Clear and practical examples"
        assert web.locator("#subject").input_value() == "Workshop note"
        assert web.evaluate("window.editEvents") == 2
        assert web.evaluate("window.submits") == 0
        popup.get_by_role("button", name="Undo last edit").click()
        status(popup, "Restored and verified 2 fields")
        assert web.locator("#feedback").input_value() == "Previous"
        assert web.locator("#subject").input_value() == "Old subject"
        print(f"PASS {edition}: preview, actual two-field edit, verified receipt, input events and undo", flush=True)

        for label in ["Secret token", "Password", "Email", "Read only", "Hidden", "Notes"]:
            task(popup, f"Fill {label} with Blocked")
            error(popup, "No unique editable field")
        assert web.locator("#secret").input_value() == "protected"
        assert web.locator("#password").input_value() == "protected"
        assert web.locator("#email").input_value() == "fixture@example.test"
        assert web.locator("#readonly").input_value() == "protected"
        assert web.locator("#hidden").input_value() == "protected"
        assert web.locator("#note-a").input_value() == web.locator("#note-b").input_value() == ""
        task(popup, "Submit the form")
        error(popup, "never submits")
        assert web.evaluate("window.submits") == 0
        print(f"PASS {edition}: sensitive, hidden/read-only, ambiguous-field and submit refusals", flush=True)

        task(popup, "Fill Feedback with New plan")
        status(popup, "Ready to edit 1 field")
        web.locator("#feedback").fill("User changed it")
        popup.get_by_role("button", name="Apply reviewed edits").click()
        error(popup, "reviewed field disappeared or changed")
        assert web.locator("#feedback").input_value() == "User changed it"
        task(popup, "Fill Subject with Reviewed subject")
        status(popup, "Ready to edit 1 field")
        popup.get_by_role("button", name="Apply reviewed edits").click()
        status(popup, "Applied and verified 1 field")
        web.locator("#subject").fill("User's newer edit")
        popup.get_by_role("button", name="Undo last edit").click()
        error(popup, "won't overwrite your newer edits")
        assert web.locator("#subject").input_value() == "User's newer edit"
        print(f"PASS {edition}: stale apply and undo collision do not overwrite user changes", flush=True)

        task(popup, "Fill Feedback with Tab check")
        status(popup, "Ready to edit 1 field")
        second = ctx.new_page(); second.goto(base_url + "/form?second=1"); second.bring_to_front()
        popup.get_by_role("button", name="Apply reviewed edits").click()
        error(popup, "reviewed tab is no longer active")
        assert second.locator("#feedback").input_value() == "Previous"
        assert web.locator("#feedback").input_value() == "User changed it"
        second.close(); web.bring_to_front()
        task(popup, "Fill Feedback with Navigation check")
        status(popup, "Ready to edit 1 field")
        web.goto(base_url + "/form?changed=1"); web.bring_to_front()
        popup.get_by_role("button", name="Apply reviewed edits").click()
        expect(popup.get_by_role("alert")).to_be_visible()
        assert web.locator("#feedback").input_value() == "Previous"
        print(f"PASS {edition}: tab switch and document navigation do not apply stale edits", flush=True)

        web.goto(base_url + "/table"); web.bring_to_front()
        with popup.expect_download(timeout=15000) as event:
            popup.get_by_role("button", name="Export table", exact=True).click()
        dl = event.value
        path = work / dl.suggested_filename
        dl.save_as(path)
        rows = list(csv.reader(io.StringIO(path.read_text(encoding="utf-8"))))
        assert rows == [["Item", "Quantity"], ['Widget, "special"', "7"], ["'=2+2", "9"]], rows
        status(popup, "3 rows")
        web.goto(base_url + "/tables"); web.bring_to_front()
        task(popup, "Export table"); status(popup, "Found 2 tables")
        popup.locator("#hush-table").select_option("table-2")
        web.locator("table").nth(1).locator("td").last.evaluate("(e)=>e.textContent=\'16\'")
        popup.get_by_role("button", name="Export selected CSV").click()
        error(popup, "Reviewed table changed")
        task(popup, "Export table"); status(popup, "Found 2 tables")
        popup.locator("#hush-table").select_option("table-2")
        second = ctx.new_page(); second.goto(base_url + "/table?second=1"); second.bring_to_front()
        popup.get_by_role("button", name="Export selected CSV").click()
        error(popup, "reviewed tab is no longer active")
        second.close(); web.bring_to_front()
        with popup.expect_download(timeout=15000) as event:
            popup.get_by_role("button", name="Export selected CSV").click()
        dl = event.value; path = work / dl.suggested_filename; dl.save_as(path)
        assert list(csv.reader(io.StringIO(path.read_text(encoding="utf-8")))) == [["Name", "Price"], ["Book", "16"]]
        status(popup, "2 rows")
        web.goto(base_url + "/article"); web.bring_to_front()
        with popup.expect_download(timeout=15000) as event:
            popup.get_by_role("button", name="Save text", exact=True).click()
        dl = event.value; path = work / dl.suggested_filename; dl.save_as(path)
        saved = path.read_text(encoding="utf-8")
        assert "9 AM" in saved and "6 PM" in saved and "Sunday" in saved
        status(popup, "Download requested")
        print(f"PASS {edition}: actual downloaded CSV/string contents, formula escaping, stale/multi-table and cross-tab guards, text artifact", flush=True)

        if with_model:
            with popup.expect_download(timeout=120000) as event:
                task(popup, "Summarize this page in one sentence and save it")
            dl = event.value; path = work / dl.suggested_filename; dl.save_as(path)
            summary = path.read_text(encoding="utf-8")
            assert "9" in summary and "6" in summary and "Sunday" in summary, repr(summary)
            status(popup, "prepared locally")
            assert "SmolLM2-360M-Instruct" in popup.locator(".hush-task-meta").inner_text()
            method = popup.locator(".hush-task-meta").inner_text()
            print(f"PASS {edition}: real SmolLM2 attempt with grounded summary downloaded ({method}): {summary!r}", flush=True)

            web.goto(base_url + "/chat"); web.bring_to_front()
            task(popup, "Draft a reply saying I can attend at 3 PM.")
            status(popup, "Local draft ready", timeout=120000)
            draft = popup.locator(".hush-task-output").inner_text()
            assert "3" in draft and len(draft) >= 8, repr(draft)
            assert web.locator("#message").input_value() == ""
            assert popup.locator("#hush-target").input_value() == "field-1"
            popup.get_by_role("button", name="Apply draft (not send)").click()
            status(popup, "Applied and verified 1 field")
            assert web.locator("#message").input_value() == draft
            assert web.evaluate("window.submits") == 0
            popup.get_by_role("button", name="Undo last edit").click()
            status(popup, "Restored and verified 1 field")
            assert web.locator("#message").input_value() == ""
            print(f"PASS {edition}: real SmolLM2 draft, actual insertion, no send, undo: {draft!r}", flush=True)

        if edition == "store":
            assert popup.get_by_role("button", name="Suggestions", exact=True).count() == 0, "Proposed store variant must not include legacy mode."
            if not with_model:
                # Only test missing-engine behavior when port is unused. Never
                # send a generation command to an existing local engine.
                try:
                    with socket.create_connection(("127.0.0.1", 9138), timeout=.3):
                        engine_running = True
                except OSError:
                    engine_running = False
                if not engine_running:
                    web.goto(base_url + "/article"); web.bring_to_front()
                    task(popup, "Summarize this page")
                    error(popup, "Page edits and exports need no engine")
                    assert popup.get_by_role("heading", name="What should Hush do?").is_visible()
                    print("PASS store: optional generation missing-engine error; browser tasks remain available", flush=True)
            print(f"PASS {edition}: proposed store variant contains Tasks only", flush=True)
        else:
            # Development editions still retain their legacy Suggestions UI.
            popup.get_by_role("button", name="Suggestions", exact=True).click()
            expect(popup.get_by_role("button", name="Suggestions", exact=True)).to_have_attribute("aria-pressed", "true")
            popup.get_by_role("button", name="Tasks", exact=True).click()
            expect(popup.get_by_role("heading", name="What should Hush do?" if edition == "store" else "Let’s get things done.")).to_be_visible()
        if edition != "store":
            web.goto(base_url + "/form"); popup.bring_to_front()
            # Browser-local voice is explicitly mocked, no real microphone or network speech.
            popup.evaluate("""() => {
              class FakeSpeech {
                static async available(options) {
                  if (options.processLocally !== true) throw new Error('Not local');
                  return 'available';
                }
                get processLocally() { return this.local; }
                set processLocally(value) { this.local = value; }
                start() { if (!this.local) throw new Error('Not local'); this.onaudiostart?.(); }
                stop() { this.onresult?.({resultIndex: 0, results: [{isFinal: true, 0: {transcript: 'Fill Feedback with Voice fixture'}}]}); this.onend?.(); }
                abort() {}
              }
              Object.defineProperty(window, 'SpeechRecognition', {value: FakeSpeech, configurable:true});
            }""")
            assert "rgba" in popup.locator(".hush-dev-shell").evaluate("(node) => getComputedStyle(node).backgroundColor")
            popup.get_by_role("button", name="Dictate one task").click()
            popup.get_by_role("button", name="Stop dictation").click()
            expect(popup.locator("#hush-task-command")).to_have_value("Fill Feedback with Voice fixture")
            assert web.locator("#feedback").input_value() == "Previous"
            assert web.evaluate("window.editEvents") == 0
            popup.get_by_role("button", name="Silent chat").click()
            assert popup.get_by_role("button", name="Dictate one task").count() == 0
            expect(popup.get_by_role("heading", name="Chat without actions")).to_be_visible()
            popup.get_by_role("button", name="Tasks", exact=True).click()
            expect(popup.locator("#hush-task-command")).to_have_value("")
            web.bring_to_front()
            print("PASS packaged development glass UI, local transcript-only mocked voice, listening session and silent mode", flush=True)
        else:
            assert popup.get_by_role("button", name="Dictate one task").count() == 0
            assert popup.get_by_role("button", name="Silent chat").count() == 0
            print(f"PASS {edition}: legacy mode retained; no uncaught popup errors", flush=True)
        assert not errors, errors
    finally:
        ctx.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--edition", choices=["lite", "full", "both", "store"], default="both")
    parser.add_argument("--browser-channel", default="msedge" if os.name == "nt" else "chromium")
    parser.add_argument("--browser-executable", help="Optional installed Chromium executable for a private test profile")
    parser.add_argument("--with-model", action="store_true")
    parser.add_argument("--screenshot-dir", type=Path, help="Optional screenshots of synthetic fixture popup only")
    args = parser.parse_args()
    if args.screenshot_dir: args.screenshot_dir.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
    base_url = f"http://127.0.0.1:{server.server_port}"
    editions = ["lite", "full"] if args.edition == "both" else [args.edition]
    try:
        with tempfile.TemporaryDirectory(prefix="hush-action-tests-", ignore_cleanup_errors=True) as d:
            root = Path(d)
            proc = start_model(root) if args.with_model else None
            try:
                if proc: verify_origin_rejection()
                with sync_playwright() as pw:
                    for edition in editions:
                        test_edition(pw, base_url, edition, args.with_model, args.browser_channel, root, args.browser_executable, args.screenshot_dir)
            finally:
                if proc:
                    proc.terminate()
                    proc.wait(timeout=20)
    finally:
        server.shutdown(); server.server_close()
    print("ALL HUSH BROWSER ACTION TESTS PASSED", flush=True)


if __name__ == "__main__":
    main()
