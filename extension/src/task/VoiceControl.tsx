import { useEffect, useRef, useState } from "react";
import {createPortal} from "react-dom";
import {requestLocalWhisperPermission,validWhisperPair} from "./localWhisper";
import {friendlyReviewEdition,managedPair} from "./managedConnection";
import { ListeningSession, VoiceInput, groqRecognizer, type VoiceRoute, type VoiceState,type SpeechApproval } from "./voice";

export type VoiceActivity = {state:VoiceState;notice:string;preview:string};
type VoiceMode = "once" | "session" | null;

export function VoiceControl({ onTranscript, disabled, reviewLabel = "Do task", compact=false, preferredMode="session", preferredRoute="local", onActivity, onCommand, onSessionEnd }: { onTranscript: (text: string) => void; disabled: boolean; reviewLabel?: string; compact?: boolean; preferredMode?: "once"|"session"; preferredRoute?:VoiceRoute; onActivity?: (value:VoiceActivity|null)=>void; onCommand?:(text:string)=>void; onSessionEnd?:()=>void }) {
  const [state, setState] = useState<VoiceState>("idle");
  const [mode, setMode] = useState<VoiceMode>(null);
  const [consentPending,setConsentPending]=useState(false);
  const [activeRoute,setActiveRoute]=useState<VoiceRoute>("local");
  const wantsGroq=preferredRoute==="groq-whisper";
  const wantsCompanion=preferredRoute==="local-whisper";
  const wantsModel=wantsGroq||wantsCompanion;
  const [pairingCode,setPairingCode]=useState("");
  const [pairingBusy,setPairingBusy]=useState(false);
  const consentAttempt=useRef(0);
  const disabledRef=useRef(disabled);disabledRef.current=disabled;
  const clearConsent=()=>{consentAttempt.current++;setConsentPending(false);setPairingCode("");setPairingBusy(false);};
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
      setState(next); if (next === "idle") {setMode(null);setActiveRoute("local");clearConsent();}
      const friendlyMessage=friendlyReviewEdition
        ? /Microphone permission was denied|Microphone API or active browser document|Microphone request failed/i.test(message)?"Allow microphone once in the browser, then press Listen again."
        : /Checking paired local Whisper|reconnecting paired local Whisper/i.test(message)?"Connecting voice…"
        : /Local Whisper ·/i.test(message)?message.replace(/Local Whisper ·\s*/i,"")
        : /Local companion rejected|Could not connect to paired localhost|Local companion returned/i.test(message)?"Voice connection isn't ready. You can still type."
        :message
        :message;
      setNotice(friendlyMessage.replace("choose Do task", "choose " + (friendlyReviewEdition?"Send":reviewLabel)));
    };
    const input = new VoiceInput(update, text => callback.current(text));
    const listening = new ListeningSession(update, text => callback.current(text), undefined,undefined,undefined,undefined,text=>commandCallback.current?.(text));
    voice.current = input; session.current = listening;
    const cancelAll = (notice: string) => { clearConsent();if(actualState.current==="idle")return; input.cancel(notice); listening.cancel(notice); };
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
    return () => { window.removeEventListener("hush-other-voice-start", cancelForOtherVoice); window.removeEventListener("hush-read-aloud-start", cancelForReading);window.removeEventListener("hush-read-aloud-end",resumeReading);window.removeEventListener("hush-voice-stop",stopForSilent); window.removeEventListener("pagehide", cancelForClosing); document.removeEventListener("visibilitychange", cancelForVisibility); consentAttempt.current++;input.dispose(); listening.dispose(); voice.current = null; session.current = null; };
  }, [reviewLabel]);
  useEffect(() => { if (disabled && state !== "idle" && !handsfree.current) { voice.current?.cancel(); session.current?.cancel(); } }, [disabled, state]);
  useEffect(()=>{clearConsent();if(actualState.current!=="idle"){voice.current?.cancel("Speech route changed. Microphone off.");session.current?.cancel("Speech route changed. Microphone off.");}},[preferredRoute,preferredMode]);
  useEffect(()=>{if(disabled)clearConsent();},[disabled]);
  function begin(next: Exclude<VoiceMode, null>, approval?:SpeechApproval, managed=false) {
    if (disabledRef.current || actualState.current !== "idle" || document.visibilityState !== "visible") {clearConsent();return;}
    // Model routes require a fresh explicit action; native recognition is never an automatic fallback.
    if(wantsModel){
      if(next!=="session"||!onCommand||wantsGroq&&!groqRecognizer()){
        clearConsent();setNotice("Model speech needs an available adapter and hands-free mode. No microphone started.");return;
      }
      if(!approval){if(friendlyReviewEdition&&wantsCompanion){void connectManaged();return;}setConsentPending(true);return;}
      if((!consentPending&&!(friendlyReviewEdition&&managed&&wantsCompanion))||approval.route!==preferredRoute||approval.confirmed!==true)return;
      clearConsent();
    }else if(approval)return;
    window.dispatchEvent(new CustomEvent("hush-other-voice-start",{detail:owner.current}));
    window.dispatchEvent(new Event("hush-dictation-start"));
    handsfree.current=next==="session"&&!!onCommand;
    setMode(next);setActiveRoute(preferredRoute);
    if (next === "once") void voice.current?.start(navigator.language || "en-US");
    else void session.current?.start(navigator.language || "en-US",handsfree.current,approval);
  }
  async function connectManaged(){
    if(!friendlyReviewEdition||pairingBusy||disabledRef.current||document.visibilityState!=="visible")return;
    const stamp=++consentAttempt.current;setPairingBusy(true);setNotice("Connecting voice…");
    try{
      // The browser owns this one-time permission prompt. Invoke in the click.
      const allowed=await requestLocalWhisperPermission();
      if(stamp!==consentAttempt.current||disabledRef.current||document.visibilityState!=="visible")return;
      if(!allowed)throw Error("Voice connection permission wasn't granted. You can still type.");
      const pair=await managedPair("speech");
      if(stamp!==consentAttempt.current||disabledRef.current||document.visibilityState!=="visible")return;
      setPairingBusy(false);begin("session",{route:"local-whisper",confirmed:true,pairingCode:pair},true);
    }catch(e){if(stamp===consentAttempt.current){setPairingBusy(false);setNotice(e instanceof Error?e.message:"Voice isn't connected. You can still type.");}}
    finally{if(stamp===consentAttempt.current)setPairingBusy(false);}
  }
  function openMicPermission(){
    clearConsent();
    if(typeof chrome!=="undefined"&&chrome.tabs?.create&&chrome.runtime?.getURL)void chrome.tabs.create({url:chrome.runtime.getURL("src/mic-permission/index.html")}).catch(()=>setNotice("Could not open microphone permission setup."));
  }
  async function confirmCompanion(){
    if(!wantsCompanion||!consentPending||pairingBusy||disabled||!validWhisperPair(pairingCode.trim())||document.visibilityState!=="visible")return;
    const pair=pairingCode.trim(),attempt=++consentAttempt.current;
    setPairingCode("");setPairingBusy(true);
    // Permissions request must be invoked directly from this user click.
    const allowed=await requestLocalWhisperPermission();
    if(attempt!==consentAttempt.current)return;
    setPairingBusy(false);
    if(!allowed){clearConsent();setNotice("Local Whisper connection permission not granted. No microphone started or fallback used.");return;}
    begin("session",{route:"local-whisper",confirmed:true,pairingCode:pair});
  }
  const active = state !== "idle";
  const groqConsent=consentPending&&!active&&wantsGroq&&<section className="hush-mini-options hush-voice" aria-label="Groq Whisper consent">
    <strong>Use Groq Whisper for this listening session?</strong>
    <p>External transcription: microphone speech clips, including speech before “Hush”, are sent to Groq via the configured preview service. Audio leaves this device. Avoid passwords, codes and confidential conversation. No other provider is used. Stops or Silent cancel unfinished audio and waiting commands. Approval ends with this session (maximum 15 minutes).</p>
    <button type="button" className="hush-task-primary" disabled={disabled||!groqRecognizer()||preferredMode!=="session"} onClick={()=>begin("session",{route:"groq-whisper",confirmed:true})}>Approve Groq and start listening</button>
    <button type="button" onClick={()=>{clearConsent();setNotice("Groq Whisper cancelled. Microphone did not start.");}}>Cancel</button>
  </section>;
  const companionConsent=!friendlyReviewEdition&&consentPending&&!active&&wantsCompanion&&<section className="hush-mini-options hush-voice" aria-label="Local Whisper companion setup">
    <strong>Connect local speech model</strong>
    <p>Speech is transcribed on this computer by the optional installed model companion. It reports its actual model after pairing. The browser extension does not bundle model weights (Whisper Base about 57 MiB) or Python runtime. Install and start the companion using the Hush extension ID; it prints a fresh pairing code. No online speech fallback or automatic model download.</p>
    {typeof location!=="undefined"&&/^(?:chrome|moz)-extension:\/\//.test(location.origin)&&<p>Pin this exact extension origin in the companion launcher: <code>{location.origin}</code></p>}
    <button type="button" disabled={pairingBusy||disabled} onClick={()=>{clearConsent();if(typeof chrome!=="undefined"&&chrome.tabs?.create&&chrome.runtime?.getURL)void chrome.tabs.create({url:chrome.runtime.getURL("src/mic-permission/index.html")}).catch(()=>setNotice("Could not open microphone permission setup."));}}>Enable microphone (first-time setup)</button><p>Use this top-level permission page if the side panel cannot display the microphone prompt. It immediately stops tracks; no audio is recorded or sent. Close it and reactivate Hush afterward.</p>
    <label htmlFor="hush-companion-pair">Pairing code from local companion</label>
    <input id="hush-companion-pair" type="password" autoComplete="off" spellCheck={false} value={pairingCode} maxLength={128} disabled={pairingBusy} onChange={e=>setPairingCode(e.target.value)}/>
    <p>Allow the optional localhost connection if prompted. The first browser permission dialog may end page activation: after Allow, click the Hush toolbar icon on your page again, open Model Listen and re-enter the current pairing code. No microphone starts from that expired activation. Speech audio stays on this computer; Stop or Silent clears the session. Do not speak passwords or sensitive codes. Pairing is kept in memory only.</p>
    <button type="button" className="hush-task-primary" disabled={disabled||pairingBusy||!validWhisperPair(pairingCode.trim())||preferredMode!=="session"} onClick={()=>void confirmCompanion()}>{pairingBusy?"Checking permission…":"Pair and start local model"}</button>
    <button type="button" onClick={()=>{clearConsent();setNotice("Local Whisper pairing cancelled. Microphone did not start.");}}>Cancel</button>
  </section>;
  const consent=groqConsent||companionConsent;
  useEffect(()=>{if(onActivity)onActivity(active||pairingBusy||!notice.startsWith("Start listening")?{state:pairingBusy?"checking":state,notice,preview}:null);},[onActivity,state,notice,preview,active,pairingBusy]);
  if(compact) {
    const stop=()=>{if(mode==="session")session.current?.stop();else if(state==="listening")voice.current?.stop();else voice.current?.cancel();};
    return <div className="hush-mini-listen" aria-label="Voice listening" title={notice}>
      <button type="button" className={"hush-listen-pill"+(state==="listening"?" is-listening":active?" is-waiting":"")} aria-label={active?"Stop listening":wantsCompanion&&friendlyReviewEdition?"Start listening":wantsCompanion?"Start local model listening":wantsGroq?"Start Groq Model listening":"Start listening session"} disabled={(!active&&(disabled||consentPending||pairingBusy||(wantsModel&&preferredMode!=="session")))||state==="finishing"} onClick={active?stop:()=>begin(preferredMode)}>
        <span className="hush-listen-dot" aria-hidden="true"/><span>{pairingBusy||state==="checking"?"Connecting":state==="finishing"?"Stopping":state==="listening"?(activeRoute==="local-whisper"?(friendlyReviewEdition?"Listening":"Model listening"):activeRoute==="groq-whisper"?"Groq listening":"Listening"):wantsCompanion?(friendlyReviewEdition?"Listen":"Model Listen"):wantsGroq?"Groq Listen":"Listen"}</span>{active&&<span aria-hidden="true">■</span>}
      </button>
      {friendlyReviewEdition&&pairingBusy&&<button type="button" className="hush-mini-cancel" onClick={()=>{clearConsent();setNotice("Voice connection cancelled.");}} aria-label="Cancel connecting">×</button>}
      {active&&<button type="button" className="hush-mini-cancel" aria-label="Cancel listening" title="Stop microphone and cancel waiting commands" onClick={()=>{voice.current?.cancel();session.current?.cancel();}}>×</button>}
      <span className="hush-sr-only" role="status">{notice}</span>
      {friendlyReviewEdition&&!active&&!pairingBusy&&/allow microphone once|microphone permission|microphone request|microphone API/i.test(notice)&&<button type="button" onClick={openMicPermission} className="hush-mini-icon" title="Allow microphone once" aria-label="Allow microphone once">🎙</button>}
      {consent&&(document.getElementById("hush-groq-consent-slot")?createPortal(consent,document.getElementById("hush-groq-consent-slot")!):consent)}

    </div>;
  }
  return <div className="hush-voice" aria-label="Voice listening">
    {!active && <>
      <button className="hush-task-primary" type="button" disabled={disabled||consentPending} onClick={() => begin("session")}>{wantsCompanion?"Pair local Whisper":wantsGroq?"Start Groq Whisper session":"Start listening session"}</button>
      <button type="button" disabled={disabled||wantsModel} onClick={() => begin("once")}>Dictate one task</button>
      <p>{wantsCompanion?"Local Whisper companion needs manual pairing.":wantsGroq?"Optional Groq Whisper external transcription, explicit approval required.":"Continuous local listening while this panel is open; stop anytime. Safety limits: 15 minutes or 5 minutes without final speech. Review your transcript before taking action."}</p>{consent}
    </>}
    {active && <>
      <span className="hush-mic-indicator" role="status">{state === "checking" ? activeRoute==="local-whisper"?"Checking paired local Whisper":activeRoute==="groq-whisper"?"Checking approved Groq route":"Checking local microphone support" : state === "finishing" ? "Stopping microphone" : activeRoute==="local-whisper"?"Local Whisper mic session active":activeRoute==="groq-whisper"?"Groq Whisper mic session active":"Mic session active"}</span>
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
