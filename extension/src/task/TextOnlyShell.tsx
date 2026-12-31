import {useCallback,useEffect,useRef,useState} from "react";
import {TaskPanel,type TaskStatus,type UndoRef} from "./TaskPanel";
import {GuidePanel} from "../guide/GuidePanel";
import {ProfilePage} from "../profile/ProfilePage";
import {SilentChat} from "./SilentChat";
import type {OverlayStatus} from "../panel/topbarProtocol";
import "./compact.css";
import "./text-only.css";
type Mode = "tasks" | "guide" | "chat" | "profile";
export function TextOnlyShell({privacyUrl,onOverlayStatus,onClose}:{privacyUrl:string;onOverlayStatus?:(status:OverlayStatus)=>void;onClose:()=>void}){
 const [mode,setMode]=useState<Mode>("tasks");
 const [busy,setBusy]=useState(false),[settings,setSettings]=useState(false),[requestFill,setRequestFill]=useState(false);
 const [status,setStatus]=useState<TaskStatus>("idle");
 const undo=useRef<UndoRef|null>(null);
 const report=useCallback((s:TaskStatus)=>setStatus(s),[]);
 useEffect(()=>onOverlayStatus?.({mic:"off",task:busy?"working":status,silent:true}),[status,busy,onOverlayStatus]);
 useEffect(()=>{const open=()=>setSettings(true);window.addEventListener("hush-topbar-settings",open);return()=>window.removeEventListener("hush-topbar-settings",open);},[]);
 const switchMode=(m:Mode)=>{if(busy)return;setMode(m);setStatus("idle");setSettings(false);setRequestFill(false);};
 const statusText=busy?"Thinking / working":status==="review"?"Review":status==="ready"?"Ready":status==="needs_attention"?"Check":"Ready";
 const bar=()=> <><nav className="hush-mini-bar hush-text-nav" aria-label="Hush text controls">
    <span className="hush-mini-brand" title="Hush">h<span>.</span></span>
    <span className="hush-text-status" role="status">{mode==="tasks"?statusText:mode==="guide"?"Guide":mode==="chat"?"Chat only":"My details"}</span>
    {mode!=="tasks"&&<button type="button" disabled={busy} onClick={()=>switchMode("tasks")}>Back</button>}
    <button className="hush-mini-icon" type="button" aria-label="Settings" aria-expanded={settings} onClick={()=>setSettings(v=>!v)}>⚙</button>
    <button className="hush-mini-icon hush-text-close" type="button" aria-label="Cancel and close Hush" title="Cancel and close" onClick={onClose}>×</button>
 </nav>{settings&&<section className="hush-mini-options" aria-label="Settings"><div className="hush-settings-actions">
   <button disabled={busy} onClick={()=>switchMode("profile")}>My details</button><button disabled={busy} onClick={()=>switchMode("guide")}>Guide</button><button disabled={busy} onClick={()=>switchMode("chat")}>Chat only</button>
 </div><small>Text only. Review changes and any provider sharing. No microphone, audio, or automatic submission.</small><a href={privacyUrl} target="_blank" rel="noopener noreferrer">Privacy</a></section>}</>;
 return <div className="hush-task-shell hush-compact-shell hush-topbar-shell hush-text-only">
  {mode==="tasks"?<TaskPanel friendly compactBar={()=>bar()} undoBridge={undo} onBusyChange={setBusy} onTaskStatus={report}
   onProfileFill={()=>{setSettings(false);setRequestFill(true);setMode("profile");}}/>:
  <>{bar()}{mode==="profile"?<ProfilePage undoBridge={undo} onBusyChange={setBusy} requestFill={requestFill}/>:mode==="guide"?<GuidePanel undoBridge={undo} onBusyChange={setBusy}/>:<SilentChat compact onBusyChange={setBusy}/>}</>}
 </div>
}
