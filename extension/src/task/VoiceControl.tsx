import { useEffect, useRef, useState } from "react";
import {createPortal} from "react-dom";
import { ListeningSession, VoiceInput, groqRecognizer, type VoiceRoute, type VoiceState } from "./voice";

export type VoiceActivity = {state:VoiceState;notice:string;preview:string};
type VoiceMode = "once" | "session" | null;

export function VoiceControl({ onTranscript, disabled, reviewLabel = "Do task", compact=false, preferredMode="session", preferredRoute="local", onActivity, onCommand, onSessionEnd }: { onTranscript: (text: string) => void; disabled: boolean; reviewLabel?: string; compact?: boolean; preferredMode?: "once"|"session"; preferredRoute?:VoiceRoute; onActivity?: (value:VoiceActivity|null)=>void; onCommand?:(text:string)=>void; onSessionEnd?:()=>void }) {
  const [state, setState] = useState<VoiceState>("idle");
  const [mode, setMode] = useState<VoiceMode>(null);
  const [consentPending,setConsentPending]=useState(false);
  const [activeRoute,setActiveRoute]=useState<VoiceRoute>("local");
  const wantsGroq=preferredRoute==="groq-whisper";
  const [notice, setNotice] = useState(onCommand?"Start listening. Say Hush followed by a task. Stop anytime.":"Start listening, speak your task, and stop to review the transcript. You can always edit it.");
  const [preview,setPreview]=useState("");
  const actualState=useRef<VoiceState>("idle");
  const voice = useRef<VoiceInput | null>(null);
  const session = useRef<ListeningSession | null>(null);
  const owner = useRef(Symbol("hush-voice-control"));
  const commandCallback=useRef(onCommand);commandCallback.current=onCommand;
  const sessionEnd=useRef(onSessionEnd);sessionEnd.current=onSessionEnd;
  const handsfree=useRef(false);
  const callback = useRef(onTranscript);
  callback.current = onTranscript;
  useEffect(() => {
    const update = (next: VoiceState, message: string, live="") => {
      if(next==="idle"&&handsfree.current){handsfree.current=false;sessionEnd.current?.();}
      actualState.current=next;setPreview(live);
      setState(next); if (next === "idle") {setMode(null);setActiveRoute("local");setConsentPending(false);}
      setNotice(message.replace("choose Do task", "choose " + reviewLabel));
    };
    const input = new VoiceInput(update, text => callback.current(text));
    const listening = new ListeningSession(update, text => callback.current(text), undefined,undefined,undefined,undefined,text=>commandCallback.current?.(text));
    voice.current = input; session.current = listening;
    const cancelAll = (notice: string) => { setConsentPending(false);if(actualState.current==="idle")return; input.cancel(notice); listening.cancel(notice); };
    const cancelForReading = () => {if(!listening.suspendForSpeech())cancelAll("Dictation cancelled for read-aloud.");};
    const resumeReading=()=>listening.resumeAfterSpeech();
    const stopForSilent=()=>cancelAll("Silent mode: microphone off.");
    const cancelForClosing = () => cancelAll("Dictation stopped because the popup closed or became inactive.");
    const cancelForVisibility = () => { if (document.visibilityState !== "visible") cancelForClosing(); };
    const cancelForOtherVoice = (event:Event) => { if ((event as CustomEvent).detail !== owner.current) cancelAll("Listening switched to another task input."); };
    window.addEventListener("hush-other-voice-start", cancelForOtherVoice);
    window.addEventListener("hush-read-aloud-start", cancelForReading);
    window.addEventListener("hush-read-aloud-end",resumeReading);window.addEventListener("hush-voice-stop",stopForSilent);
    window.addEventListener("pagehide", cancelForClosing);
    document.addEventListener("visibilitychange", cancelForVisibility);
    return () => { window.removeEventListener("hush-other-voice-start", cancelForOtherVoice); window.removeEventListener("hush-read-aloud-start", cancelForReading);window.removeEventListener("hush-read-aloud-end",resumeReading);window.removeEventListener("hush-voice-stop",stopForSilent); window.removeEventListener("pagehide", cancelForClosing); document.removeEventListener("visibilitychange", cancelForVisibility); input.dispose(); listening.dispose(); voice.current = null; session.current = null; };
  }, [reviewLabel]);
  useEffect(() => { if (disabled && state !== "idle" && !handsfree.current) { voice.current?.cancel(); session.current?.cancel(); } }, [disabled, state]);
  useEffect(()=>{setConsentPending(false);if(actualState.current!=="idle"){voice.current?.cancel("Speech route changed. Microphone off.");session.current?.cancel("Speech route changed. Microphone off.");}},[preferredRoute,preferredMode]);
  useEffect(()=>{if(disabled)setConsentPending(false);},[disabled]);
  function begin(next: Exclude<VoiceMode, null>, approvedGroq=false) {
    if (disabled || actualState.current !== "idle" || document.visibilityState !== "visible") {setConsentPending(false);return;}
    // Selecting Groq or choosing Listen never starts a microphone. A second explicit consent action is required.
    if(wantsGroq){
      if(next!=="session"||!onCommand||!groqRecognizer()){setConsentPending(false);setNotice("Groq Whisper needs an available preview adapter and hands-free mode. No microphone started.");return;}
      if(!approvedGroq){setConsentPending(true);return;}
      if(!consentPending)return;
      setConsentPending(false);
    }else if(approvedGroq)return;
    window.dispatchEvent(new CustomEvent("hush-other-voice-start",{detail:owner.current}));
    window.dispatchEvent(new Event("hush-dictation-start"));
    handsfree.current=next==="session"&&!!onCommand;
    setMode(next);setActiveRoute(wantsGroq?"groq-whisper":"local");
    if (next === "once") void voice.current?.start(navigator.language || "en-US");
    else void session.current?.start(navigator.language || "en-US",handsfree.current,wantsGroq?{route:"groq-whisper",confirmed:true}:undefined);
  }
  const active = state !== "idle";
  const consent=consentPending&&!active&&wantsGroq&&<section className="hush-mini-options hush-voice" aria-label="Groq Whisper consent">
    <strong>Use Groq Whisper for this listening session?</strong>
    <p>External transcription: microphone speech clips, including speech before “Hush”, are sent to Groq via the configured preview service. Audio leaves this device. Avoid passwords, codes and confidential conversation. No other provider is used. Stops or Silent cancel unfinished audio and waiting commands. Approval ends with this session (maximum 15 minutes).</p>
    <button type="button" className="hush-task-primary" disabled={disabled||!groqRecognizer()||preferredMode!=="session"} onClick={()=>begin("session",true)}>Approve Groq and start listening</button>
    <button type="button" onClick={()=>{setConsentPending(false);setNotice("Groq Whisper cancelled. Microphone did not start.");}}>Cancel</button>
  </section>;
  useEffect(()=>{if(onActivity)onActivity(active||!notice.startsWith("Start listening")?{state,notice,preview}:null);},[onActivity,state,notice,preview,active]);
  if(compact) {
    const stop=()=>{if(mode==="session")session.current?.stop();else if(state==="listening")voice.current?.stop();else voice.current?.cancel();};
    return <div className="hush-mini-listen" aria-label="Voice listening" title={notice}>
      <button type="button" className={"hush-listen-pill"+(state==="listening"?" is-listening":active?" is-waiting":"")} aria-label={active?"Stop listening":wantsGroq?"Start Groq Whisper listening":"Start listening session"} disabled={(!active&&(disabled||consentPending||(wantsGroq&&preferredMode!=="session")))||state==="finishing"} onClick={active?stop:()=>begin(preferredMode)}>
        <span className="hush-listen-dot" aria-hidden="true"/><span>{state==="checking"?"Connecting":state==="finishing"?"Stopping":state==="listening"?(activeRoute==="groq-whisper"?"Groq listening":"Listening"):wantsGroq?"Groq Listen":"Listen"}</span>{active&&<span aria-hidden="true">■</span>}
      </button>
      {active&&<button type="button" className="hush-mini-cancel" aria-label="Cancel listening" title="Stop microphone and cancel waiting commands" onClick={()=>{voice.current?.cancel();session.current?.cancel();}}>×</button>}
      <span className="hush-sr-only" role="status">{notice}</span>
      {consent&&(document.getElementById("hush-groq-consent-slot")?createPortal(consent,document.getElementById("hush-groq-consent-slot")!):consent)}

    </div>;
  }
  return <div className="hush-voice" aria-label="Voice listening">
    {!active && <>
      <button className="hush-task-primary" type="button" disabled={disabled||consentPending} onClick={() => begin("session")}>{wantsGroq?"Start Groq Whisper session":"Start listening session"}</button>
      <button type="button" disabled={disabled||wantsGroq} onClick={() => begin("once")}>Dictate one task</button>
      <p>{wantsGroq?"Optional Groq Whisper external transcription, explicit approval required.":"Continuous local listening while this panel is open; stop anytime. Safety limits: 15 minutes or 5 minutes without final speech. Review your transcript before taking action."}</p>{consent}
    </>}
    {active && <>
      <span className="hush-mic-indicator" role="status">{state === "checking" ? activeRoute==="groq-whisper"?"Checking approved Groq route":"Checking local microphone support" : state === "finishing" ? "Stopping microphone" : activeRoute==="groq-whisper"?"Groq Whisper mic session active":"Mic session active"}</span>
      <button type="button" className="hush-mic-stop" disabled={state === "finishing"} onClick={() => {
        if (mode === "session") session.current?.stop();
        else if (state === "listening") voice.current?.stop();
        else voice.current?.cancel();
      }}>{mode === "session" ? "Stop listening" : "Stop dictation"}</button>
      <button type="button" onClick={() => { voice.current?.cancel(); session.current?.cancel(); }}>Cancel dictation</button>
    </>}
    <p aria-live="polite">{notice}</p>
  </div>;
}
