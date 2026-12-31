import {useEffect,useRef,useState} from "react";
import {GroqReviewPreview,GROQ_REVIEW_CONSENT,GROQ_REVIEW_MODEL,GROQ_REVIEW_ROUTE,requestGroqReviewPermission,type GroqReviewState} from "./groqReviewPreview";
import {managedPair} from "./managedConnection";
import type {OverlayMic} from "../panel/topbarProtocol";
import {guardPanelVersion,capturePanelVersion} from "../panel/target";

export type ClickSpeechActivity={mic:OverlayMic;message:string;error?:boolean};
export function ClickSpeech({disabled,onText,onActivity}:{disabled:boolean;onText:(text:string)=>void;onActivity:(value:ClickSpeechActivity|null)=>void}){
 const [active,setActive]=useState(false),[consent,setConsent]=useState(false),[understood,setUnderstood]=useState(false);
 const work=useRef<GroqReviewPreview>(),epoch=useRef(0),mounted=useRef(false),latest=useRef({disabled,onText,onActivity});
 latest.current={disabled,onText,onActivity};
 function stop(notice?:string){epoch.current++;work.current?.stop();work.current=undefined;if(mounted.current){setActive(false);setConsent(false);latest.current.onActivity(notice?{mic:"off",message:notice}:null);}}
 useEffect(()=>{mounted.current=true;const revoke=()=>stop();const visibility=()=>{if(document.visibilityState!=="visible")stop();};
  for(const event of ["hush-voice-stop","hush-dictation-start","pagehide"])window.addEventListener(event,revoke);
  document.addEventListener("visibilitychange",visibility);
  return()=>{mounted.current=false;stop();for(const event of ["hush-voice-stop","hush-dictation-start","pagehide"])window.removeEventListener(event,revoke);document.removeEventListener("visibilitychange",visibility);};
 },[]);
 useEffect(()=>{if(disabled)stop();},[disabled]);
 async function begin(){
  if(disabled||active||(!consent&&!understood)||document.visibilityState!=="visible")return;
  setUnderstood(true);
  setConsent(false);setActive(true);const stamp=++epoch.current,version=capturePanelVersion();
  const valid=()=>{if(!mounted.current||stamp!==epoch.current||latest.current.disabled||document.visibilityState!=="visible")return false;try{guardPanelVersion(version);return true;}catch{return false;}};
  latest.current.onActivity({mic:"connecting",message:"Connecting to speech recognition…"});
  try{
   const allowed=await requestGroqReviewPermission();if(!valid())return;
   if(!allowed)throw Error("Voice connection permission was not granted. You can still type.");
   const pair=await managedPair("speech");if(!valid())return;
   const state=(s:GroqReviewState)=>{
    if(!valid())return;
    if(s==="review"){setActive(false);latest.current.onActivity({mic:"off",message:"Transcript ready. Check the words and press Send."});}
    else if(s==="stopped"||s==="no-wake"){setActive(false);latest.current.onActivity({mic:"off",message:"No speech received. Tap the mic to try again."});}
    else if(s==="error")setActive(false);
    else latest.current.onActivity({mic:s==="checking"?"connecting":s==="transcribing"?"finishing":"listening",message:s==="checking"?"Connecting…":s==="transcribing"?"Transcribing…":s==="repeat"?"Please repeat clearly.":"Listening… speak your command, then pause."});
   };
   const next=new GroqReviewPreview(pair,{onState:state,onReviewText:r=>{if(valid())latest.current.onText(r.command);},onError:code=>{if(valid()){setActive(false);latest.current.onActivity({mic:"off",message:code.startsWith("mic-")?"Microphone unavailable. Use browser microphone settings once, then reopen Hush.":"Speech recognition unavailable or free preview limit reached. Type your command instead.",error:true});}}},undefined,true);
   work.current=next;await next.start({route:GROQ_REVIEW_ROUTE,model:GROQ_REVIEW_MODEL,consent:GROQ_REVIEW_CONSENT,freeTierConfirmed:true,previewOnly:true});
  }catch(e){if(valid()){setActive(false);latest.current.onActivity({mic:"off",message:e instanceof Error?e.message:"Voice unavailable. Type instead.",error:true});}}
 }
 return <><button type="button" className={"hush-design-icon"+(active?" is-recording":"")} aria-label={active?"Cancel speech capture":"Click to speak"} title={active?"Cancel speech capture":"Click to speak · Groq Turbo (one free-tier clip, editable before Send)"} disabled={disabled} onClick={()=>active?stop("Microphone off."):understood?void begin():setConsent(v=>!v)}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-4 0h8"/></svg></button>
 {consent&&<div className="hush-design-speech-consent"><strong>Click to speak</strong><p>One short clip goes to Groq Turbo for transcription, only on the verified free preview. Check and edit the transcript before sending. Avoid passwords or private speech.</p><button type="button" onClick={()=>void begin()}>Speak now</button><button type="button" onClick={()=>setConsent(false)}>Cancel</button></div>}</>
}
