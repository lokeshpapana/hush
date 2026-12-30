"""Real Chromium UI with synthetic recognition only; no audio, provider, token or API."""
from pathlib import Path
import os
from tempfile import TemporaryDirectory
import subprocess
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
HARNESS = """
import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {VoiceControl} from "./src/task/VoiceControl";
import "./src/task/task.css";
import "./src/task/compact.css";
window.calls={checks:0,starts:0,aborts:0,commands:[]};
class Groq {
 static route="groq-whisper"; route="groq-whisper"; processLocally=false;
 static async available(opts){window.calls.checks++; window.calls.options=opts;return "available";}
 start(){if(this.processLocally!==false)throw Error("Wrong recognition mode");window.calls.starts++;this.onaudiostart?.();}
 abort(){window.calls.aborts++;}
 stop(){this.abort();}
}
window.__HUSH_GROQ_SPEECH__=Groq;
function App(){
 const [route,setRoute]=useState("local");
 const [mode,setMode]=useState("session");
 return <div className="hush-task-shell hush-compact-shell">
 <select aria-label="Route" value={route} onChange={e=>setRoute(e.target.value)}><option value="local">Local</option><option value="groq-whisper">Groq</option></select>
 <select aria-label="Mode" value={mode} onChange={e=>setMode(e.target.value)}><option value="session">Hands-free</option><option value="once">One task</option></select>
 <nav className="hush-mini-bar"><VoiceControl compact preferredRoute={route} preferredMode={mode} onTranscript={()=>{throw Error("wrong flow")}} onCommand={t=>window.calls.commands.push(t)} disabled={false}/>
 <button onClick={()=>window.dispatchEvent(new Event("hush-voice-stop"))}>Silent</button></nav>
 <div id="hush-groq-consent-slot"/>
 </div>
}
createRoot(document.getElementById("app")).render(<App/>);
"""
with TemporaryDirectory() as d:
    dest = Path(d)
    subprocess.run(["node","--input-type=module","-e",
                    "import {build} from 'esbuild'; import fs from 'node:fs'; await build({stdin:{contents:fs.readFileSync(0,'utf8'),loader:'tsx',resolveDir:process.cwd()},bundle:true,outfile:process.argv[1],format:'iife'});",
                    str(dest/"app.js")], cwd=ROOT, input=HARNESS, text=True, check=True)
    (dest/"index.html").write_text('<!doctype html><link rel="stylesheet" href="app.css"><main id="app"></main><script src="app.js"></script>')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get("HUSH_TEST_BROWSER") or None,headless=True,args=["--no-sandbox"])
        page=browser.new_page(viewport={"width":340,"height":500})
        page.goto((dest/"index.html").as_uri())
        select=page.get_by_label("Route")
        select.select_option("groq-whisper")
        listen=page.get_by_role("button",name="Start Groq Whisper listening")
        listen.click()
        consent=page.get_by_label("Groq Whisper consent")
        expect(consent).to_be_visible()
        expect(consent).to_contain_text("Audio leaves this device")
        expect(consent).to_contain_text("including speech before")
        assert page.evaluate("window.calls.starts") == 0
        assert page.evaluate("window.calls.checks") == 0
        page.get_by_role("button",name="Cancel",exact=True).click()
        expect(consent).not_to_be_visible()
        assert page.evaluate("window.calls.starts") == 0
        listen.click()
        page.get_by_role("button",name="Silent",exact=True).click()
        expect(consent).not_to_be_visible()
        assert page.evaluate("window.calls.starts") == 0
        listen.click()
        expect(consent).to_be_visible()
        page.get_by_role("button",name="Approve Groq and start listening").click()
        expect(page.get_by_role("button",name="Stop listening")).to_be_visible()
        assert page.evaluate("window.calls.starts") == 1
        assert set(page.evaluate("window.calls.options")) == {"langs"}
        page.get_by_role("button",name="Silent",exact=True).click()
        expect(listen).to_be_visible()
        assert page.evaluate("window.calls.aborts") == 1
        listen.click()
        expect(consent).to_be_visible()
        assert page.evaluate("window.calls.starts") == 1
        page.get_by_role("button",name="Cancel",exact=True).click()
        page.get_by_label("Mode").select_option("once")
        expect(listen).to_be_disabled()
        assert page.evaluate("window.calls.starts") == 1
        browser.close()
print("Groq consent UI: readable disclosure, selecting route/Listen sends nothing, cancel and Silent before approval, explicit approval, Silent abort, fresh approval, one-task refusal passed.")
