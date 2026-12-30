import {useEffect,useRef,useState,type ReactNode} from "react";
import {TaskPanel,type UndoRef} from "./TaskPanel";
import {VoiceControl} from "./VoiceControl";
import {SpeakControl,ReplyVoiceContext} from "./SpeakControl";
import {SilentChat} from "./SilentChat";
import {GuidePanel} from "../guide/GuidePanel";
import {ProfilePage} from "../profile/ProfilePage";
import "./compact.css";

type Mode="tasks"|"guide"|"silent"|"profile";
type VoiceChoice={id:string;label:string};

function Icon({name}: {name:"gear"|"keyboard"|"back"}) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name==="gear"?<><circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M18.4 5.6l-2.1 2.1m-8.6 8.6-2.1 2.1"/></>:name==="keyboard"?<><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M7 14h.1m3.9 0h6"/></>:<path d="M19 12H5m7-7-7 7 7 7"/>}
  </svg>;
}

export function CompactShell({privacyUrl}: {privacyUrl:string}) {
  const [mode,setMode]=useState<Mode>("tasks");
  const [requestedFill,setRequestedFill]=useState(false);
  const [settings,setSettings]=useState(false);
  const [busy,setBusy]=useState(false);
  const [autoReply,setAutoReply]=useState(false);
  const [voiceURI,setVoiceURI]=useState("");
  const [listenMode,setListenMode]=useState<"session"|"once">("session");
  const [voices,setVoices]=useState<VoiceChoice[]>([]);
  const undoBridge=useRef<UndoRef|null>(null);
  useEffect(()=>{
    const synth=globalThis.speechSynthesis;
    if(!synth)return;
    const update=()=>{try{setVoices(synth.getVoices().filter(v=>v.localService===true && !!v.voiceURI).map(v=>({id:v.voiceURI,label:v.name+" · "+v.lang})));}catch{setVoices([]);}};
    update(); synth.addEventListener?.("voiceschanged",update);
    return ()=>synth.removeEventListener?.("voiceschanged",update);
  },[]);
  function choose(next:Mode){
    if(busy)return;
    setSettings(false);
    setRequestedFill(false);
    setMode(next);
    // The task voice/speech components are unmounted when leaving Tasks.
    // Silent Chat never mounts a microphone or audio control.
  }
  function bar(listen?:ReactNode, typeButton?:ReactNode){
    return <>
      <nav className="hush-mini-bar" aria-label="Hush controls">
        <span className="hush-mini-brand" title="Hush">h<span>.</span></span>
        {mode==="tasks"?<>{listen}{typeButton}</>:<button className="hush-mini-icon" disabled={busy} aria-label="Back to Tasks" title="Back to Tasks" onClick={()=>choose("tasks")}><Icon name="back"/></button>}
        {mode==="guide"&&<span className="hush-mini-mode">Guide</span>}{mode==="profile"&&<span className="hush-mini-mode">Profile</span>}
        <button className={"hush-mini-silent"+(mode==="silent"?" is-silent":"")} disabled={busy} aria-pressed={mode==="silent"} onClick={()=>choose(mode==="silent"?"tasks":"silent")} title="Text only — no microphone or audio"><span className="hush-silent-dot" aria-hidden="true"/>{mode==="silent"?"Silent on":"Silent"}</button>
        <button className="hush-mini-icon hush-mini-settings" aria-label="Settings" title="Settings" aria-expanded={settings} onClick={()=>setSettings(v=>!v)}><Icon name="gear"/></button>
      </nav>
      {settings&&<section className="hush-mini-options" aria-label="Settings">
        <div className="hush-settings-header"><strong>Settings</strong><button className="hush-mini-icon" aria-label="Close settings" onClick={()=>setSettings(false)}>×</button></div>
        <label className="hush-settings-line"><span>Speak new replies</span><input type="checkbox" checked={autoReply} disabled={mode==="silent"||mode==="profile"||busy} onChange={e=>setAutoReply(e.target.checked)}/></label>
        <label className="hush-settings-line" htmlFor="hush-local-voice">Voice</label>
        <select id="hush-local-voice" value={voiceURI} disabled={busy} onChange={e=>setVoiceURI(e.target.value)}>
          <option value="">Device default</option>
          {voices.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}
          {voiceURI&&!voices.some(v=>v.id===voiceURI)&&<option value={voiceURI}>Selected voice unavailable</option>}
        </select>
        {!voices.length&&<small>No on-device voice reported by this browser.</small>}
        <label className="hush-settings-line" htmlFor="hush-listen-mode">Listening</label>
        <select id="hush-listen-mode" value={listenMode} disabled={mode==="silent"||mode==="profile"||busy} onChange={e=>setListenMode(e.target.value==="once"?"once":"session")}><option value="session">Continuous session</option><option value="once">One task</option></select>
        <div className="hush-settings-actions"><button disabled={busy} onClick={()=>choose("profile")}>My details</button><button disabled={busy} onClick={()=>choose("guide")}>Guide & queues</button><a href={privacyUrl} target="_blank" rel="noopener noreferrer">Privacy</a></div>
        <small>Voice stays local. Silent mode never listens or speaks. Preferences are temporary to this panel.</small>
      </section>}
    </>;
  }
  return <ReplyVoiceContext.Provider value={{voiceURI,autoReply:mode!=="silent"&&mode!=="profile"&&autoReply}}>
    <div className="hush-task-shell hush-compact-shell">
      {mode==="tasks"?<TaskPanel friendly undoBridge={undoBridge} onBusyChange={setBusy} onProfileFill={()=>{setSettings(false);setRequestedFill(true);setMode("profile");}}
        compactBar={(setText,disabled,expanded,toggle)=>bar(
          <VoiceControl compact preferredMode={listenMode} onTranscript={setText} disabled={disabled}/>,
          <button className="hush-mini-icon" aria-expanded={expanded} aria-label={expanded?"Hide task input":"Type a task"} title={expanded?"Hide task input":"Type a task"} disabled={disabled} onClick={toggle}><Icon name="keyboard"/></button>
        )}
        responseAddon={(text,disabled)=><SpeakControl text={text} disabled={disabled} autoEligible/>}
      />:<>{bar()}{mode==="silent"?<SilentChat compact onBusyChange={setBusy}/>:mode==="profile"?<ProfilePage undoBridge={undoBridge} onBusyChange={setBusy} requestFill={requestedFill}/>:<GuidePanel onBusyChange={setBusy}/>}</>}
    </div>
  </ReplyVoiceContext.Provider>;
}
