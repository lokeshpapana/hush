import type {OverlayStatus} from "../panel/topbarProtocol";
import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {TaskPanel,type UndoRef} from "./TaskPanel";
import {VoiceControl,type VoiceActivity} from "./VoiceControl";
import {localRecognizer,groqRecognizer,type VoiceRoute} from "./voice";
import {localWhisperEdition} from "./localWhisper";
import {friendlyReviewEdition} from "./managedConnection";
import {GroqReviewControl} from "./GroqReviewControl";
import {SpeakControl,ReplyVoiceContext} from "./SpeakControl";
import {SilentChat} from "./SilentChat";
import {GuidePanel} from "../guide/GuidePanel";
import {ProfilePage} from "../profile/ProfilePage";
import "./compact.css";

declare const __HUSH_GROQ_REVIEW_PREVIEW__:boolean;
type Mode="tasks"|"guide"|"silent"|"profile";
type VoiceChoice={id:string;label:string};

function Icon({name}: {name:"gear"|"keyboard"|"back"}) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name==="gear"?<><circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M18.4 5.6l-2.1 2.1m-8.6 8.6-2.1 2.1"/></>:name==="keyboard"?<><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M7 14h.1m3.9 0h6"/></>:<path d="M19 12H5m7-7-7 7 7 7"/>}
  </svg>;
}

export function CompactShell({privacyUrl,minimalBar=false,onOverlayStatus}: {privacyUrl:string;minimalBar?:boolean;onOverlayStatus?:(status:OverlayStatus)=>void}) {
  const [mode,setMode]=useState<Mode>("tasks");
  const [requestedFill,setRequestedFill]=useState(false);
  const [packMessage,setPackMessage]=useState("");
  const [packBusy,setPackBusy]=useState(false);
  const [activity,setActivity]=useState<VoiceActivity|null>(null);
  const [groqActivity,setGroqActivity]=useState<VoiceActivity|null>(null);
  const [guideVoice,setGuideVoice]=useState<Record<"goal"|"steps",VoiceActivity|null>>({goal:null,steps:null});
  const reportGuideVoice=useCallback((input:"goal"|"steps",value:VoiceActivity|null)=>setGuideVoice(old=>{
    const previous=old[input];
    if(previous?.state===value?.state&&previous?.notice===value?.notice&&previous?.preview===value?.preview)return old;
    return {...old,[input]:value};
  }),[]);
  const [settings,setSettings]=useState(false);
  const [busy,setBusy]=useState(false);
  const [silentAfterTask,setSilentAfterTask]=useState(false);
  const [autoReply,setAutoReply]=useState(false);
  const [voiceURI,setVoiceURI]=useState("");
  const [listenMode,setListenMode]=useState<"session"|"once">("session");
  const defaultSpeechRoute:VoiceRoute=localWhisperEdition?"local-whisper":"local";
  const [speechRoute,setSpeechRoute]=useState<VoiceRoute>(defaultSpeechRoute);
  const groqAvailable=!!groqRecognizer();
  const [voices,setVoices]=useState<VoiceChoice[]>([]);
  const undoBridge=useRef<UndoRef|null>(null);
  useEffect(()=>{
    const synth=globalThis.speechSynthesis;
    if(!synth)return;
    const update=()=>{try{setVoices(synth.getVoices().filter(v=>v.localService===true && !!v.voiceURI).map(v=>({id:v.voiceURI,label:v.name+" · "+v.lang})));}catch{setVoices([]);}};
    update(); synth.addEventListener?.("voiceschanged",update);
    return ()=>synth.removeEventListener?.("voiceschanged",update);
  },[]);
  async function installPack(){
    const speech=localRecognizer(),lang=navigator.language||"en-US";
    if(!speech?.install||!speech.available){setPackMessage("This browser cannot install a local speech pack.");return;}
    setPackBusy(true);setPackMessage("Checking local language pack…");
    try{
      const state=await speech.available({langs:[lang],processLocally:true});
      if(state==="available"){setPackMessage("Language pack ready. Try Listen again.");return;}
      if(state!=="downloadable"&&state!=="downloading"){setPackMessage("No compatible local language pack for "+lang+".");return;}
      setPackMessage("Downloading local speech pack. This may take a while.");
      const ok=await speech.install({langs:[lang],processLocally:true});
      setPackMessage(ok?"Local speech pack ready. Try Listen again.":"Could not install local speech pack. Type instead.");
    }catch{setPackMessage("Browser could not install local speech pack. Type instead.");}
    finally{setPackBusy(false);}
  }
  useEffect(()=>{if(silentAfterTask&&!busy){setSilentAfterTask(false);setActivity(null);setSettings(false);setSpeechRoute(defaultSpeechRoute);if(defaultSpeechRoute!=="local")setListenMode("session");setMode("silent");}},[silentAfterTask,busy]);
  function choose(next:Mode){
    if(busy){if(next==="silent"){window.dispatchEvent(new Event("hush-voice-stop"));window.dispatchEvent(new Event("hush-dictation-start"));setSilentAfterTask(true);}return;}
    setSettings(false);
    setActivity(null);setGuideVoice({goal:null,steps:null});worked.current=false;setReportedTask("idle");
    if(next==="silent"){setSpeechRoute(defaultSpeechRoute);if(defaultSpeechRoute!=="local")setListenMode("session");}
    setRequestedFill(false);
    setMode(next);
    // The task voice/speech components are unmounted when leaving Tasks.
    // Silent Chat never mounts a microphone or audio control.
  }
  const worked=useRef(false),statusSeen=useRef(false);
  const [reportedTask,setReportedTask]=useState<"idle"|"working"|"review"|"ready"|"needs_attention">("idle");
  // The generic status callback is consumed by the separately integrated TaskPanel update.
  const reportTask=useCallback((value:"idle"|"working"|"review"|"ready"|"needs_attention")=>{statusSeen.current=true;setReportedTask(value);},[]);
  const taskStatusProps={onTaskStatus:reportTask};
  useEffect(()=>{
    if(busy)worked.current=true;
    const spoken=mode==="guide"?Object.values(guideVoice).find(v=>v?.state==="listening")||Object.values(guideVoice).find(v=>v?.state==="checking"||v?.state==="finishing"):groqActivity||activity;
    const mic=mode==="silent"||mode==="profile"?"off":spoken?.state==="listening"?"listening":spoken?.state==="checking"&&!spoken.notice.startsWith("Speaking reply")?"connecting":spoken?.state==="finishing"?"finishing":"off";
    onOverlayStatus?.({mic,task:busy?"working":mode!=="tasks"?"idle":statusSeen.current?reportedTask:worked.current?"check":"idle",silent:mode==="silent"||silentAfterTask});
  },[activity?.state,activity?.notice,groqActivity?.state,groqActivity?.notice,guideVoice,busy,mode,silentAfterTask,reportedTask]);
  useEffect(()=>{
    if(!onOverlayStatus)return;
    const silent=()=>choose("silent");const settings=()=>setSettings(true);
    window.addEventListener("hush-topbar-silent",silent);window.addEventListener("hush-topbar-settings",settings);
    return()=>{window.removeEventListener("hush-topbar-silent",silent);window.removeEventListener("hush-topbar-settings",settings);};
  },[busy,mode,onOverlayStatus]);
  function bar(listen?:ReactNode, typeButton?:ReactNode,groqReview?:ReactNode){
    return <>
      <nav className="hush-mini-bar" aria-label="Hush controls">
        <span className="hush-mini-brand" title="Hush">h<span>.</span></span>
        {mode==="tasks"?<>{listen}{typeButton}</>:<button className="hush-mini-icon" disabled={busy} aria-label="Back to Tasks" title="Back to Tasks" onClick={()=>choose("tasks")}><Icon name="back"/></button>}
        {mode==="guide"&&<span className="hush-mini-mode">Guide</span>}{mode==="profile"&&<span className="hush-mini-mode">Profile</span>}
        <button className={"hush-mini-silent"+(mode==="silent"?" is-silent":"")} aria-pressed={mode==="silent"||silentAfterTask} onClick={()=>choose(mode==="silent"?"tasks":"silent")} title="Text only — no microphone or audio"><span className="hush-silent-dot" aria-hidden="true"/>{mode==="silent"||silentAfterTask?"Silent on":"Silent"}</button>
        <button className="hush-mini-icon hush-mini-settings" aria-label="Settings" title="Settings" aria-expanded={settings} onClick={()=>setSettings(v=>!v)}><Icon name="gear"/></button>
      </nav>
      {mode==="tasks"&&<div id="hush-groq-consent-slot"/>}
      {mode==="tasks"&&activity&&(!minimalBar||activity.state!=="listening"||!!activity.preview)&&<section className={"hush-activity-glass hush-voice-activity "+(activity.state==="listening"?"is-live":"")} aria-label="Listening activity">
        <div className="hush-activity-header"><span className="hush-activity-signal" aria-hidden="true"/><strong>{activity.state==="listening"?"Listening now":activity.state==="checking"?(activity.notice.startsWith("Speaking reply")?"Speaking reply":"Connecting microphone"):activity.state==="finishing"?"Finishing transcript":/ready/.test(activity.notice)?"Transcript ready":"Microphone off"}</strong>{activity.state==="idle"&&<button aria-label="Close listening status" onClick={()=>setActivity(null)}>×</button>}</div>
        <p role="status">{activity.notice}</p>
        {activity.preview&&<div className="hush-live-transcript"><small>HEARD SO FAR</small><p>{activity.preview}</p></div>}
        {activity.state==="listening"&&!activity.preview&&<small>Waiting for speech…</small>}
        {activity.state==="idle"&&activity.notice.includes("language pack unavailable")&&localRecognizer()?.install&&<div><button disabled={packBusy} onClick={()=>void installPack()}>Install local speech pack (optional)</button><small> Browser downloads a local language model; no audio is uploaded.</small>{packMessage&&<p role="status">{packMessage}</p>}</div>}

      </section>}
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
        <select id="hush-listen-mode" value={listenMode} disabled={mode==="silent"||mode==="profile"||busy} onChange={e=>{const next=e.target.value==="once"?"once":"session";if(next==="once"&&speechRoute!=="local")return;setListenMode(next);}}><option value="session">Hands-free session</option><option value="once" disabled={speechRoute!=="local"}>One task (legacy native only)</option></select>
        {(groqAvailable||localWhisperEdition)&&<><label className="hush-settings-line" htmlFor="hush-speech-route">Speech recognition</label>
        <select id="hush-speech-route" value={speechRoute} disabled={mode!=="tasks"||busy||!!(activity&&activity.state!=="idle")} onChange={e=>{const route=e.target.value as VoiceRoute;setSpeechRoute(route);if(route!=="local")setListenMode("session");}}>
          {localWhisperEdition&&<option value="local-whisper">{friendlyReviewEdition?"Private voice":"Local model companion · recommended"}</option>}
          <option value="local">{localWhisperEdition?"Legacy browser-local recognition (explicit alternate)":"Private local recognition"}</option>
          {groqAvailable&&<option value="groq-whisper">Groq Whisper · external preview</option>}
        </select><small>{friendlyReviewEdition?"Voice is connected automatically during private review setup. Your browser may ask once to allow the microphone.":"Model routes are hands-free only and require explicit setup/approval for each session. No automatic fallback to browser-native or another provider."}</small></>}
        {groqReview}
        <div className="hush-settings-actions"><button disabled={busy} onClick={()=>choose("profile")}>My details</button><button disabled={busy} onClick={()=>choose("guide")}>Guide & queues</button><a href={privacyUrl} target="_blank" rel="noopener noreferrer">Privacy</a></div>
        <small>Say “Hush” before a request. Keeps listening while tasks run; briefly pauses for its own speech. Stop or Silent ends listening. Reviews remain required.</small>
      </section>}
    </>;
  }
  return <ReplyVoiceContext.Provider value={{voiceURI,autoReply:!silentAfterTask&&mode!=="silent"&&mode!=="profile"&&autoReply}}>
    <div className={"hush-task-shell hush-compact-shell"+(minimalBar?" hush-topbar-shell":"")}>
      {mode==="tasks"?<TaskPanel {...taskStatusProps} friendly undoBridge={undoBridge} onBusyChange={setBusy} onProfileFill={()=>{setSettings(false);setActivity(null);setRequestedFill(true);setMode("profile");}}
        compactBar={(setText,disabled,expanded,toggle,enqueue,clearQueue)=>bar(
          <VoiceControl compact preferredMode={listenMode} preferredRoute={speechRoute} onActivity={setActivity} onCommand={enqueue} onSessionEnd={clearQueue} onTranscript={setText} disabled={disabled||!!groqActivity}/>,
          <button className="hush-mini-icon" aria-expanded={expanded} aria-label={expanded?"Hide message input":friendlyReviewEdition?"Chat or task":"Type a task"} title={expanded?"Hide message input":friendlyReviewEdition?"Chat or task":"Type a task"} disabled={disabled} onClick={toggle}><Icon name="keyboard"/></button>,
          typeof __HUSH_GROQ_REVIEW_PREVIEW__!=="undefined"&&__HUSH_GROQ_REVIEW_PREVIEW__&&<GroqReviewControl disabled={disabled||!!(activity&&activity.state!=="idle")} onActivity={setGroqActivity} onStage={text=>{clearQueue();setText(text);setSettings(false);}}/>
        )}
        responseAddon={(text,disabled)=><SpeakControl text={text} disabled={disabled} autoEligible/>}
      />:<>{bar()}{mode==="silent"?<SilentChat compact onBusyChange={setBusy}/>:mode==="profile"?<ProfilePage undoBridge={undoBridge} onBusyChange={setBusy} requestFill={requestedFill}/>:<GuidePanel onBusyChange={setBusy} undoBridge={undoBridge} onVoiceActivity={onOverlayStatus?reportGuideVoice:undefined}/>}</>}
    </div>
  </ReplyVoiceContext.Provider>;
}
