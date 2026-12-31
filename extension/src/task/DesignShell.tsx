import {useCallback,useEffect,useRef,useState} from "react";
import {TaskPanel,type TaskStatus,type UndoRef} from "./TaskPanel";
import {GuidePanel} from "../guide/GuidePanel";
import {ProfilePage} from "../profile/ProfilePage";
import {SilentChat} from "./SilentChat";
import {ClickSpeech,type ClickSpeechActivity} from "./ClickSpeech";
import type {OverlayStatus} from "../panel/topbarProtocol";
import "./compact.css";
import "./design-review.css";
type Mode="tasks"|"guide"|"chat"|"profile";
export function DesignShell({privacyUrl,onOverlayStatus,onClose}:{privacyUrl:string;onOverlayStatus?:(status:OverlayStatus)=>void;onClose:()=>void}){
 const [mode,setMode]=useState<Mode>("tasks"),[busy,setBusy]=useState(false),[settings,setSettings]=useState(false),[requestFill,setRequestFill]=useState(false);
 const [status,setStatus]=useState<TaskStatus>("idle"),[speech,setSpeech]=useState<ClickSpeechActivity|null>(null);
 const undo=useRef<UndoRef|null>(null);
 const report=useCallback((s:TaskStatus)=>setStatus(s),[]);
 const overlay=useRef(onOverlayStatus);overlay.current=onOverlayStatus;
 useEffect(()=>{overlay.current?.({mic:mode==="tasks"?speech?.mic??"off":"off",task:busy?"working":status,silent:mode==="chat"});},[speech?.mic,mode,status,busy]);
 useEffect(()=>{if(busy)setSpeech(null);},[busy]);
 useEffect(()=>{const open=()=>setSettings(true);window.addEventListener("hush-topbar-settings",open);return()=>window.removeEventListener("hush-topbar-settings",open);},[]);
 const switchMode=(m:Mode)=>{if(busy)return;window.dispatchEvent(new Event("hush-voice-stop"));setSpeech(null);setMode(m);setStatus("idle");setSettings(false);setRequestFill(false);};
 const close=()=>{window.dispatchEvent(new Event("hush-voice-stop"));onClose();};
 const statusLabel=speech?.mic==="listening"?"Listening":speech?.mic==="connecting"?"Connecting":speech?.mic==="finishing"?"Transcribing":busy?"Working":status==="review"?"Review":status==="needs_attention"?"Check":status==="ready"?"Ready":"Idle";
 const heading=()=> <header className="hush-design-heading"><strong>Hush</strong><span className={"hush-design-dot "+(statusLabel==="Listening"?"live":statusLabel==="Working"||statusLabel==="Transcribing"?"working":"")} role="status" aria-label={statusLabel} title={statusLabel}/>{mode!=="tasks"&&<button type="button" onClick={()=>switchMode("tasks")} disabled={busy}>Back</button>}<button className="hush-design-close" type="button" aria-label="Cancel and close Hush" title="Cancel and close Hush" onClick={close}>×</button></header>;
 const options=settings&&<section className="hush-design-options" aria-label="Settings"><header><strong>Settings</strong><button type="button" aria-label="Close settings" onClick={()=>setSettings(false)}>×</button></header><div className="hush-settings-actions"><button type="button" disabled={busy} onClick={()=>switchMode("profile")}>My details</button><button type="button" disabled={busy} onClick={()=>switchMode("guide")}>Guide</button><button type="button" disabled={busy} onClick={()=>switchMode("chat")}>Chat only</button></div><small>Microphone off until you choose to speak. Groq Turbo is a private free-tier review connection; no automatic submission. Text works without a voice connection.</small><button type="button" disabled={busy} onClick={()=>{window.dispatchEvent(new Event("hush-voice-stop"));void chrome.tabs.create({url:chrome.runtime.getURL("src/mic-permission/index.html")}).catch(()=>setSpeech({mic:"off",message:"Could not open microphone setup.",error:true}));}}>Microphone permission</button><a href={privacyUrl} target="_blank" rel="noopener noreferrer">Privacy</a></section>;
 return <div className="hush-task-shell hush-compact-shell hush-topbar-shell hush-design">
 {mode==="tasks"?<TaskPanel friendly compactBar={heading} undoBridge={undo} onBusyChange={setBusy} onTaskStatus={report}
  commandAddon={(setText,disabled)=><><button type="button" className="hush-design-icon" aria-label="Settings" title="Settings" aria-expanded={settings} onClick={()=>setSettings(v=>!v)}><svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M10 2h4l.7 3 2 .9 2.6-1.4 2 3.5-2 2.1.2 2.4 2 2.2-2 3.5-2.9-1-2 1-.6 3h-4l-.6-3-2-1-2.9 1-2-3.5 2-2.2.2-2.4-2-2.1 2-3.5 2.6 1.4 2-.9z"/><circle cx="12" cy="12" r="3.1"/></svg></button><span className="hush-design-divider"/><ClickSpeech disabled={disabled||settings} onText={setText} onActivity={setSpeech}/></>}
  onProfileFill={()=>{setSpeech(null);setSettings(false);setRequestFill(true);setMode("profile");}}/>:
  <><section className="hush-design-command">{heading()}</section>{mode==="profile"?<ProfilePage undoBridge={undo} onBusyChange={setBusy} requestFill={requestFill}/>:mode==="guide"?<GuidePanel undoBridge={undo} onBusyChange={setBusy}/>:<SilentChat compact onBusyChange={setBusy}/>}</>}
 {options}
 {speech&&<section className="hush-design-output hush-design-speech" role={speech.error?"alert":"status"}><header className="hush-output-heading"><strong>{speech.mic==="off"?"Speech":statusLabel}</strong><button type="button" aria-label="Close speech panel" onClick={()=>{window.dispatchEvent(new Event("hush-voice-stop"));setSpeech(null);}}>×</button></header><p>{speech.message}</p></section>}
 </div>
}
