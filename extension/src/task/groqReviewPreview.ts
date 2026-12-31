/** Experimental explicit remote transcript review. This is NOT a SpeechRecognition
 * adapter: no onresult event, automatic command dispatch, provider fallback, or
 * activation outside the separately compiled development preview. */
import {pcm16,validWhisperPair} from "./localWhisper";
import {queryAuthorizedActiveTab} from "../panel/target";
import {microphoneFailure} from "../mic-permission/permission";
const BASE="http://127.0.0.1:8879/stt/";
export const GROQ_REVIEW_ORIGIN="http://127.0.0.1/*";
export const GROQ_REVIEW_MODEL="whisper-large-v3-turbo";
export const GROQ_REVIEW_ROUTE="groq-whisper-preview";
export const GROQ_REVIEW_CONSENT="I understand raw speech clips, including speech before the wake word, leave this computer for Groq. I verified this account is currently free; stop at limits, no paid fallback. I will review and edit transcripts before any task.";
declare const __HUSH_GROQ_REVIEW_PREVIEW__:boolean;
export const groqReviewEdition=typeof __HUSH_GROQ_REVIEW_PREVIEW__!=="undefined"&&__HUSH_GROQ_REVIEW_PREVIEW__===true;
const RATE=16000,SAMPLES=4096,MAX_PENDING=8,MAX_REPLY=16384,MAX_CAPTURE_MS=20000;
let startupTail:Promise<void>=Promise.resolve(),abortTail:Promise<unknown>=Promise.resolve();
export type GroqReviewApproval={route:typeof GROQ_REVIEW_ROUTE;model:typeof GROQ_REVIEW_MODEL;consent:typeof GROQ_REVIEW_CONSENT;freeTierConfirmed:true;previewOnly:true};
export type GroqReviewBudget={requestsRemaining:number;billedSecondsRemaining:number};
export type GroqReviewState="checking"|"listening"|"transcribing"|"repeat"|"review"|"no-wake"|"stopped"|"error";
export type GroqReviewText={transcript:string;command:string};
export type GroqReviewCallbacks={onState:(state:GroqReviewState,budget?:GroqReviewBudget)=>void;onReviewText:(text:GroqReviewText)=>void;onError:(code:string)=>void};
type Visibility={readonly visibilityState?:string;addEventListener(type:string,callback:EventListener):void;removeEventListener(type:string,callback:EventListener):void;};
type Page={addEventListener(type:string,callback:EventListener):void;removeEventListener(type:string,callback:EventListener):void;};
export type GroqReviewDependencies={fetch:typeof fetch;getMedia:()=>Promise<MediaStream>;audioContext:()=>AudioContext;visibility?:Visibility;page?:Page;authorize?:()=>Promise<boolean>};
class ReviewError extends Error{constructor(readonly code:string){super(code);}}
async function authorizedFixture():Promise<boolean>{try{const tab=await queryAuthorizedActiveTab(chrome);const u=new URL(tab?.url||"");return u.protocol==="http:"&&u.hostname==="127.0.0.1"&&u.port==="8877"&&!u.username&&!u.password;}catch{return false;}}
function defaults():GroqReviewDependencies{return{authorize:authorizedFixture,fetch:globalThis.fetch.bind(globalThis),getMedia:()=>navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false}),audioContext:()=>new AudioContext({sampleRate:RATE}),visibility:typeof document!=="undefined"?document:undefined,page:typeof window!=="undefined"?window:undefined};}
export async function requestGroqReviewPermission():Promise<boolean>{
  // Must be invoked directly in the operator's explicit approval click.
  try{return groqReviewEdition&&typeof chrome!=="undefined"&&!!chrome.permissions?.request&&await chrome.permissions.request({origins:[GROQ_REVIEW_ORIGIN]});}catch{return false;}
}
export function validGroqReviewApproval(value:unknown):value is GroqReviewApproval{
  if(typeof value!=="object"||value===null||Array.isArray(value))return false;
  const a=value as Record<string,unknown>;
  return Object.keys(a).length===5&&a.route===GROQ_REVIEW_ROUTE&&a.model===GROQ_REVIEW_MODEL&&a.consent===GROQ_REVIEW_CONSENT&&a.freeTierConfirmed===true&&a.previewOnly===true;
}
export function extractGroqReviewText(spoken:string):GroqReviewText|undefined{
  // Preserve the raw full transcript AND the exact value bytes. Only the
  // established leading verb separator (e.g. "fill, Subject") is normalized.
  const transcript=spoken.trim();
  const command=/^(?:hey[\s,]+)?hush[\s.,:;!?—–-]+(\p{L}.*)$/isu.exec(transcript)?.[1]?.trim()
    .replace(/^(fill|set|extract|export|save|download|summari[sz]e|explain|draft|compose|write|prepare|answer)[,.:]\s*(?=[\p{L}\p{N}"'])/iu,"$1 ");
  return command?{transcript,command}:undefined;
}
function budget(r:Record<string,unknown>):GroqReviewBudget{
  const req=r.requestsRemaining,seconds=r.billedSecondsRemaining;
  if(typeof req!=="number"||!Number.isInteger(req)||req<0||req>10||typeof seconds!=="number"||!Number.isInteger(seconds)||seconds<0||seconds>100)throw new ReviewError("preview-protocol");
  return{requestsRemaining:req,billedSecondsRemaining:seconds};
}
async function jsonObject(resp:Response):Promise<Record<string,unknown>>{
  if(!resp.ok)throw new ReviewError(resp.status===403?"preview-pairing":resp.status===429?"preview-limit":resp.status===409?"preview-stopped":"preview-http");
  if(resp.redirected||!resp.body||!(resp.headers.get("content-type")||"").toLowerCase().startsWith("application/json"))throw new ReviewError("preview-protocol");
  const reader=resp.body.getReader(),pieces:Uint8Array[]=[];let count=0;
  try{for(;;){const r=await reader.read();if(r.done)break;count+=r.value.length;if(count>MAX_REPLY)throw new ReviewError("preview-protocol");pieces.push(r.value);}}
  finally{try{await reader.cancel();}catch{/* already closed */}}
  const bytes=new Uint8Array(count);let off=0;for(const p of pieces){bytes.set(p,off);off+=p.length;}
  let o:unknown;try{o=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{throw new ReviewError("preview-protocol");}
  if(typeof o!=="object"||o===null||Array.isArray(o))throw new ReviewError("preview-protocol");return o as Record<string,unknown>;
}
export class GroqReviewPreview{
  private live=false;private used=false;private sid="";private seq=0;private recent?:GroqReviewBudget;
  private controller=new AbortController();private captureTimer?:ReturnType<typeof setTimeout>;
  private stream?:MediaStream;private context?:AudioContext;private source?:MediaStreamAudioSourceNode;private processor?:ScriptProcessorNode;private muted?:GainNode;
  private pending:ArrayBuffer[]=[];private pumping=false;
  private readonly visible=()=>{if(this.deps.visibility?.visibilityState==="hidden")this.stop();};
  private readonly pageHide=()=>this.stop();
  constructor(private readonly pair:string,private readonly callbacks:GroqReviewCallbacks,private readonly deps:GroqReviewDependencies=defaults(),private readonly dictation=false){
    if(!validWhisperPair(pair))throw new ReviewError("preview-pairing");
  }
  private state(s:GroqReviewState,b=this.recent){this.callbacks.onState(s,b);}
  private async proveScope(){if(this.deps.authorize&&!await this.deps.authorize())throw new ReviewError("preview-protected-or-unverified-page");if(!this.live)throw new ReviewError("preview-stopped");}
  private async call(action:"status"|"start"|"chunk"|"abort",signal:AbortSignal,sid?:string,seq?:number,body?:BodyInit){
    const headers:Record<string,string>={"X-Hush-Pairing":this.pair};
    if(sid!==undefined)headers["X-Hush-Session"]=sid;
    if(seq!==undefined){headers["X-Hush-Sequence"]=String(seq);headers["Content-Type"]="application/octet-stream";}
    if(action==="start")headers["Content-Type"]="application/json";
    try{return await jsonObject(await this.deps.fetch(BASE+action,{method:"POST",headers,body,signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",mode:"cors"}));}
    catch(e){throw e instanceof ReviewError?e:new ReviewError(signal.aborted?"preview-timeout":"preview-network");}
  }
  private async bounded(action:"status"|"start"|"chunk"|"abort",sid?:string,seq?:number,body?:BodyInit,linked=true){
    const c=new AbortController(),onAbort=()=>c.abort();
    if(linked){if(this.controller.signal.aborted)c.abort();else this.controller.signal.addEventListener("abort",onAbort,{once:true});}
    const timer=setTimeout(()=>c.abort(),5000);
    try{return await this.call(action,c.signal,sid,seq,body);}finally{clearTimeout(timer);if(linked)this.controller.signal.removeEventListener("abort",onAbort);}
  }
  private abortSession(sid:string){abortTail=abortTail.then(()=>this.bounded("abort",sid,undefined,undefined,false)).catch(()=>{});return abortTail;}
  private clearAudio(){
    if(this.processor)this.processor.onaudioprocess=null;
    for(const node of [this.source,this.processor,this.muted])try{node?.disconnect();}catch{/* already stopped */}
    this.source=undefined;this.processor=undefined;this.muted=undefined;
    for(const t of this.stream?.getTracks()||[])try{t.stop();}catch{/* already stopped */}this.stream=undefined;
    if(this.context){try{void this.context.close().catch(()=>{});}catch{/* already closed */}this.context=undefined;}
    this.pending=[];
  }
  private release(){
    if(!this.live)return;
    this.live=false;this.controller.abort();clearTimeout(this.captureTimer);this.clearAudio();
    this.deps.visibility?.removeEventListener("visibilitychange",this.visible);
    this.deps.page?.removeEventListener("pagehide",this.pageHide);
    const sid=this.sid;this.sid="";if(sid)void this.abortSession(sid);
  }
  /** Call immediately on Stop, Silent, disconnect/tab scope loss, or UI unmount. */
  stop(){if(!this.live)return;this.release();this.state("stopped");}
  private fail(code:string){if(!this.live)return;this.release();this.state("error");this.callbacks.onError(code);}
  private finish(text:string){
    // Stop the microphone and invalidate the active generation BEFORE exposing
    // any final text. A second result cannot overwrite a user edit.
    const spoken=text.trim();const review=extractGroqReviewText(text)||(this.dictation&&spoken?{transcript:spoken,command:spoken}:undefined);this.release();
    if(review){this.callbacks.onReviewText(review);this.state("review");}else this.state("no-wake");
  }
  /** One explicit consent, one bounded capture, one completed review result. */
  async start(approval:unknown):Promise<void>{
    if(this.used||this.live){this.callbacks.onError("preview-new-consent-required");return;}
    this.used=true;
    if(!groqReviewEdition||!validGroqReviewApproval(approval)||this.deps.visibility?.visibilityState==="hidden"){
      this.state("error");this.callbacks.onError("preview-consent");return;
    }
    // Snapshot exact constant payload so user mutation cannot change consent.
    const approved:GroqReviewApproval={route:GROQ_REVIEW_ROUTE,model:GROQ_REVIEW_MODEL,consent:GROQ_REVIEW_CONSENT,freeTierConfirmed:true,previewOnly:true};
    this.live=true;this.deps.visibility?.addEventListener("visibilitychange",this.visible);this.deps.page?.addEventListener("pagehide",this.pageHide);
    this.captureTimer=setTimeout(()=>this.stop(),MAX_CAPTURE_MS);this.state("checking");
    try{
      await this.proveScope();
      const status=await this.bounded("status");if(!this.live)return;
      if(status.ready!==true||status.engine!=="Groq Whisper preview"||status.remote!==true||status.reviewOnly!==true||status.route!==GROQ_REVIEW_ROUTE||status.model!==GROQ_REVIEW_MODEL||status.sampleRate!==RATE||status.requiresConsent!==true||status.consent!==GROQ_REVIEW_CONSENT)throw new ReviewError("preview-unverified");
      this.recent=budget(status);if(this.recent.requestsRemaining<1||this.recent.billedSecondsRemaining<10)throw new ReviewError("preview-limit");
      await this.acquire(approved);if(!this.live||!this.sid)return;
      await this.proveScope();
      let stream:MediaStream;try{stream=await this.deps.getMedia();}catch(e){throw new ReviewError(microphoneFailure(e));}
      if(!this.live){for(const t of stream.getTracks())try{t.stop();}catch{}return;}
      this.stream=stream;
      let context:AudioContext;try{context=this.deps.audioContext();}catch{throw new ReviewError("preview-context");}
      this.context=context;if(context.sampleRate!==RATE)throw new ReviewError("preview-context-rate");
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{await Promise.race([context.resume(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new ReviewError("preview-context")),5000);})]);}finally{clearTimeout(timer);}
      if(!this.live)return;if(context.state&&context.state!=="running")throw new ReviewError("preview-context");
      try{
        this.source=context.createMediaStreamSource(stream);this.processor=context.createScriptProcessor(SAMPLES,1,1);this.muted=context.createGain();this.muted.gain.value=0;
        this.processor.onaudioprocess=e=>{
          if(!this.live)return;
          try{if(this.pending.length>=MAX_PENDING)throw new ReviewError("preview-backlog");this.pending.push(pcm16(e.inputBuffer.getChannelData(0)));void this.pump();}
          catch(error){this.fail(error instanceof ReviewError?error.code:"preview-context");}
        };
        for(const t of stream.getAudioTracks())t.addEventListener("ended",()=>this.fail("preview-mic-ended"),{once:true});
        this.source.connect(this.processor);this.processor.connect(this.muted);this.muted.connect(context.destination);
      }catch{throw new ReviewError("preview-context");}
      this.state("listening");
    }catch(e){this.fail(e instanceof ReviewError?e.code:"preview-failed");}
  }
  private async acquire(approved:GroqReviewApproval){
    // Wait for cleanup of any previous accepted /start even when it completed
    // after the earlier UI had stopped. No microphone is acquired until valid SID.
    const prior=startupTail;let done!:()=>void;startupTail=new Promise<void>(r=>{done=r;});
    try{
      await prior;await abortTail;if(!this.live)return;
      const s=await this.bounded("start",undefined,undefined,JSON.stringify(approved),false);
      const sid=typeof s.session==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(s.session)?s.session:undefined;
      if(!sid||s.sampleRate!==RATE||s.remote!==true||s.reviewOnly!==true||s.model!==GROQ_REVIEW_MODEL){if(sid)await this.abortSession(sid);throw new ReviewError("preview-protocol");}
      if(!this.live){await this.abortSession(sid);return;}this.sid=sid;
    }finally{done();}
  }
  private async pump(){
    if(this.pumping||!this.live)return;this.pumping=true;
    try{while(this.live&&this.pending.length){
      const packet=this.pending.shift()!,seq=this.seq++;
      await this.proveScope();
      const r=await this.bounded("chunk",this.sid,seq,packet);if(!this.live)return;
      // Reject any ordinary final, interim, or automatic-dispatch-shaped result.
      if(r.seq!==seq||r.final!==false||r.text!==""||r.reviewOnly!==true||typeof r.reviewFinal!=="boolean"||typeof r.reviewText!=="string"||Array.from(r.reviewText).length>2000||(!r.reviewFinal&&r.reviewText!=="")||(r.reviewFinal&&!r.reviewText.trim())||r.partial!==undefined||typeof r.transcribing!=="boolean"||typeof r.speech!=="boolean"||(r.stopped!==undefined&&r.stopped!==true)||(r.warning!==undefined&&typeof r.warning!=="string")||(r.warning!==undefined&&r.reviewFinal)||(r.reviewFinal&&r.stopped!==true)||(r.stopped===true&&(r.speech||r.transcribing)))throw new ReviewError("preview-protocol");
      const b=budget(r);if(this.recent&&(b.requestsRemaining>this.recent.requestsRemaining||b.billedSecondsRemaining>this.recent.billedSecondsRemaining))throw new ReviewError("preview-protocol");this.recent=b;
      if(r.reviewFinal){this.finish(r.reviewText);return;}
      if(r.stopped){this.stop();return;}
      this.state(r.warning!==undefined?"repeat":r.transcribing?"transcribing":"listening");
    }}catch(e){this.fail(e instanceof ReviewError?e.code:"preview-failed");}finally{this.pumping=false;}
  }
}
