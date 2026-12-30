import {useEffect,useRef,useState} from "react";
import {GroqReviewPreview,GROQ_REVIEW_CONSENT,GROQ_REVIEW_MODEL,GROQ_REVIEW_ROUTE,requestGroqReviewPermission,type GroqReviewText,type GroqReviewState,type GroqReviewBudget} from "./groqReviewPreview";
import {validWhisperPair} from "./localWhisper";
import type {VoiceActivity} from "./VoiceControl";

/** Dev-only one-shot transcript review. Never calls enqueue or task execution. */
export function GroqReviewControl({disabled,onActivity,onStage}:{disabled:boolean;onActivity:(value:VoiceActivity|null)=>void;onStage:(text:string)=>void}){
  const [pair,setPair]=useState(""),[approved,setApproved]=useState(false),[state,setState]=useState<GroqReviewState>("stopped");
  const [budget,setBudget]=useState<GroqReviewBudget>(),[result,setResult]=useState<GroqReviewText>(),[error,setError]=useState("");
  const [pending,setPending]=useState(false);
  const preview=useRef<GroqReviewPreview>(),generation=useRef(0),mounted=useRef(false),disabledRef=useRef(disabled);
  disabledRef.current=disabled;
  const activity=useRef(onActivity);activity.current=onActivity;
  const active=pending||["checking","listening","transcribing","repeat"].includes(state);
  const stop=()=>{generation.current++;preview.current?.stop();preview.current=undefined;if(mounted.current){setPending(false);setState("stopped");setPair("");setApproved(false);}};
  useEffect(()=>{
    mounted.current=true;
    const cancel=()=>{stop();setResult(undefined);};
    for(const event of ["hush-voice-stop","hush-other-voice-start","hush-read-aloud-start","hush-dictation-start","pagehide"])window.addEventListener(event,cancel);
    return()=>{mounted.current=false;generation.current++;preview.current?.stop();preview.current=undefined;activity.current(null);for(const event of ["hush-voice-stop","hush-other-voice-start","hush-read-aloud-start","hush-dictation-start","pagehide"])window.removeEventListener(event,cancel);};
  },[]);
  useEffect(()=>{if(disabled&&active)stop();},[disabled,active]);
  useEffect(()=>{activity.current(active?{state:pending||state==="checking"?"checking":state==="transcribing"?"listening":"listening",notice:state==="transcribing"?"Groq is transcribing the approved clip; microphone remains active until the result or Stop. No second clip can upload.":state==="checking"||pending?"Checking Groq preview permission and quota.":"Groq preview: one external clip; review required.",preview:""}:null);},[active,pending,state]);
  async function start(){
    if(disabled||active||!approved||!validWhisperPair(pair.trim())||document.visibilityState!=="visible")return;
    const code=pair.trim(),stamp=++generation.current;
    setPair("");setApproved(false);setResult(undefined);setError("");setPending(true);
    const allowed=await requestGroqReviewPermission();
    if(!mounted.current||stamp!==generation.current||disabledRef.current||document.visibilityState!=="visible"){if(mounted.current&&stamp===generation.current)stop();return;}
    setPending(false);
    if(!allowed){setError("Local connection permission not granted; microphone did not start.");return;}
    const current=()=>mounted.current&&stamp===generation.current&&!disabledRef.current;
    const next=new GroqReviewPreview(code,{onState:(value,remaining)=>{if(current()){setState(value);setBudget(remaining);}},onReviewText:value=>{if(current())setResult(value);},onError:code=>{if(current())setError("Preview stopped: "+code+". No fallback or task execution.");}});
    preview.current=next;
    await next.start({route:GROQ_REVIEW_ROUTE,model:GROQ_REVIEW_MODEL,consent:GROQ_REVIEW_CONSENT,freeTierConfirmed:true,previewOnly:true});
  }
  return <section className="hush-mini-options" aria-label="Groq one-clip preview">
    <strong>Groq model · experimental one-clip review</strong>
    <small>Free-tier companion only; limited to the isolated local practice fixture. Not continuous listening. Say “Hush” before a task; microphone stops after one transcript or 20 seconds. Nothing runs automatically.</small>
    <p>{GROQ_REVIEW_CONSENT}</p>
    <label><input type="checkbox" checked={approved} disabled={disabled||active} onChange={e=>setApproved(e.target.checked)}/> I agree for this single capture and verified free tier.</label>
    <label htmlFor="groq-preview-pair">Temporary Groq companion pairing code</label>
    <input id="groq-preview-pair" type="password" autoComplete="off" spellCheck={false} maxLength={128} value={pair} disabled={disabled||active} onChange={e=>setPair(e.target.value)}/>
    <button disabled={disabled||active||!approved||!validWhisperPair(pair.trim())} onClick={()=>void start()}>Approve one capture</button>
    {active&&<button onClick={stop}>Stop microphone</button>}
    <small role="status">{pending?"Checking permission":state}{budget? " · "+budget.requestsRemaining+" request(s), "+budget.billedSecondsRemaining+" billed seconds left":""}</small>
    {error&&<p role="alert">{error}</p>}
    {state==="no-wake"&&<p>No exact Hush wake word; no task staged.</p>}
    {result&&<div><small>HEARD (review only)</small><p>{result.transcript}</p><button disabled={disabled||active} onClick={()=>{onStage(result.command);setResult(undefined);}}>Copy to editable task</button><button onClick={()=>setResult(undefined)}>Discard</button></div>}
  </section>;
}
