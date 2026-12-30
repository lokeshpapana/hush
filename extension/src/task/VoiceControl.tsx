import { useEffect, useRef, useState } from "react";
import { ListeningSession, VoiceInput, type VoiceState } from "./voice";

export type VoiceActivity = {state:VoiceState;notice:string;preview:string};
type VoiceMode = "once" | "session" | null;

export function VoiceControl({ onTranscript, disabled, reviewLabel = "Do task", compact=false, preferredMode="session", onActivity, onCommand, onSessionEnd }: { onTranscript: (text: string) => void; disabled: boolean; reviewLabel?: string; compact?: boolean; preferredMode?: "once"|"session"; onActivity?: (value:VoiceActivity|null)=>void; onCommand?:(text:string)=>void; onSessionEnd?:()=>void }) {
  const [state, setState] = useState<VoiceState>("idle");
  const [mode, setMode] = useState<VoiceMode>(null);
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
      setState(next); if (next === "idle") setMode(null);
      setNotice(message.replace("choose Do task", "choose " + reviewLabel));
    };
    const input = new VoiceInput(update, text => callback.current(text));
    const listening = new ListeningSession(update, text => callback.current(text), undefined,undefined,undefined,undefined,text=>commandCallback.current?.(text));
    voice.current = input; session.current = listening;
    const cancelAll = (notice: string) => { if(actualState.current==="idle")return; input.cancel(notice); listening.cancel(notice); };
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
  function begin(next: Exclude<VoiceMode, null>) {
    if (disabled || state !== "idle" || document.visibilityState !== "visible") return;
    window.dispatchEvent(new CustomEvent("hush-other-voice-start",{detail:owner.current}));
    window.dispatchEvent(new Event("hush-dictation-start"));
    handsfree.current=next==="session"&&!!onCommand;
    setMode(next);
    if (next === "once") void voice.current?.start(navigator.language || "en-US");
    else void session.current?.start(navigator.language || "en-US",handsfree.current);
  }
  const active = state !== "idle";
  useEffect(()=>{if(onActivity)onActivity(active||!notice.startsWith("Start listening")?{state,notice,preview}:null);},[onActivity,state,notice,preview,active]);
  if(compact) {
    const stop=()=>{if(mode==="session")session.current?.stop();else if(state==="listening")voice.current?.stop();else voice.current?.cancel();};
    return <div className="hush-mini-listen" aria-label="Voice listening" title={notice}>
      <button type="button" className={"hush-listen-pill"+(state==="listening"?" is-listening":active?" is-waiting":"")} aria-label={active?"Stop listening":"Start listening session"} disabled={(!active&&disabled)||state==="finishing"} onClick={active?stop:()=>begin(preferredMode)}>
        <span className="hush-listen-dot" aria-hidden="true"/><span>{state==="checking"?"Connecting":state==="finishing"?"Stopping":state==="listening"?"Listening":"Listen"}</span>{active&&<span aria-hidden="true">■</span>}
      </button>
      {active&&<button type="button" className="hush-mini-cancel" aria-label="Cancel listening" title="Stop microphone and cancel waiting commands" onClick={()=>{voice.current?.cancel();session.current?.cancel();}}>×</button>}
      <span className="hush-sr-only" role="status">{notice}</span>

    </div>;
  }
  return <div className="hush-voice" aria-label="Voice listening">
    {!active && <>
      <button className="hush-task-primary" type="button" disabled={disabled} onClick={() => begin("session")}>Start listening session</button>
      <button type="button" disabled={disabled} onClick={() => begin("once")}>Dictate one task</button>
      <p>Continuous local listening while this panel is open; stop anytime. Safety limits: 15 minutes or 5 minutes without final speech. Review your transcript before taking action.</p>
    </>}
    {active && <>
      <span className="hush-mic-indicator" role="status">{state === "checking" ? "Checking local microphone support" : state === "finishing" ? "Stopping microphone" : "Mic session active"}</span>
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
