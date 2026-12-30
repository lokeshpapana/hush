import {microphoneFailure,microphoneMessages} from "../mic-permission/permission";
/** Explicit local companion only. No native SpeechRecognition replacement, cloud route or fallback. */
const BASE="http://127.0.0.1:8878";
export const LOCAL_WHISPER_ORIGIN="http://127.0.0.1/*";
class LocalSpeechFailure extends Error {constructor(readonly code:string){super(code);}}
const localSpeechMessages:Record<string,string>={
 ...microphoneMessages,
 "companion-pairing":"Local companion rejected this extension Origin or pairing code. Restart the exact-origin companion and enter its current code.",
 "companion-busy":"Local companion has an active session or rejected a packet. Wait for cleanup and re-pair.",
 "companion-rate":"Local companion pairing limit reached. Wait one minute and retry.",
 "companion-http":"Local companion returned a server error. Check the local service and its memory/model setup.",
 "companion-network":"Could not connect to paired localhost service. Check service status and optional permission.",
 "companion-timeout":"Local companion request timed out. Check the service and retry.",
 "companion-protocol":"Local companion returned an invalid or unsupported speech receipt. No result used.",
 "companion-not-ready":"Local companion did not identify a supported offline model. No microphone started.",
 "context-rate":"Browser audio context could not supply the required 16 kHz sample rate. No audio sent.",
 "context-start":"Browser audio context could not start. Check microphone permission or device support.",
 "context-graph":"Could not connect the local microphone to the 16 kHz capture graph.",
 "mic-ended":"The microphone device stopped or was disconnected.",
 "speech-backlog":"Local speech processing fell behind. Microphone stopped to avoid dropping or mixing speech.",
};
export function localSpeechNotice(code:string|undefined):string{
 return (code&&Object.prototype.hasOwnProperty.call(localSpeechMessages,code)?localSpeechMessages[code]:"Local speech failed. Check the local service and microphone permission.")+" No fallback.";
}
function failureCode(error:unknown,fallback:string){
 return error instanceof LocalSpeechFailure?error.code:fallback;
}
let localStartupTail:Promise<void>=Promise.resolve();
let localAbortTail:Promise<unknown>=Promise.resolve();
const RATE=16000, SAMPLES=4096, MAX_PENDING=8, MAX_REPLY=16384;
const ENGINES=["Whisper base offline","Zipformer streaming offline"] as const;
type Engine=typeof ENGINES[number];
export function isLocalSpeechEngine(value:unknown):value is Engine{return ENGINES.some(engine=>engine===value);}
declare const __HUSH_LOCAL_WHISPER_COMPANION__: boolean;
export const localWhisperEdition = typeof __HUSH_LOCAL_WHISPER_COMPANION__!=="undefined" && __HUSH_LOCAL_WHISPER_COMPANION__===true;
export function validWhisperPair(code:string){return /^[A-Za-z0-9_-]{16,128}$/.test(code);}
export async function requestLocalWhisperPermission():Promise<boolean>{
  try {
    if(!localWhisperEdition||typeof chrome==="undefined"||!chrome.permissions?.request)return false;
    // Invoke directly inside the user's approval click. The manifest grant is optional.
    return await chrome.permissions.request({origins:[LOCAL_WHISPER_ORIGIN]});
  } catch {return false;}
}
type Result={isFinal:boolean;0:{transcript:string}};
type Status={warning?:boolean;transcribing:boolean;speech:boolean};
type Dependencies={
  fetch:typeof fetch; getMedia:()=>Promise<MediaStream>; audioContext:()=>AudioContext;
};
function dependencies():Dependencies {
  return {
    fetch:globalThis.fetch.bind(globalThis),
    getMedia:()=>navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false}),
    audioContext:()=>new AudioContext({sampleRate:RATE}),
  };
}
export function pcm16(input:Float32Array):ArrayBuffer{
  if(input.length!==SAMPLES)throw Error("Unexpected PCM size");
  const bytes=new ArrayBuffer(SAMPLES*2),view=new DataView(bytes);
  for(let i=0;i<input.length;i++){
    const x=Number.isFinite(input[i])?Math.max(-1,Math.min(1,input[i])):0;
    view.setInt16(i*2,Math.round(x<0?x*32768:x*32767),true);
  }
  return bytes;
}
async function responseObject(resp:Response):Promise<Record<string,unknown>>{
  if(!resp.ok)throw new LocalSpeechFailure(resp.status===403?"companion-pairing":resp.status===409?"companion-busy":resp.status===429?"companion-rate":"companion-http");
  if(resp.redirected||!resp.body)throw new LocalSpeechFailure("companion-protocol");
  const type=resp.headers.get("content-type")||"";
  if(!type.toLowerCase().startsWith("application/json"))throw Error("Invalid companion response");
  const reader=resp.body.getReader(), chunks:Uint8Array[]=[];
  let bytes=0;
  try{
    for(;;){const item=await reader.read();if(item.done)break;
      bytes+=item.value.length;if(bytes>MAX_REPLY)throw Error("Companion response too large");
      chunks.push(item.value);}
  }finally{try{await reader.cancel();}catch{/* already closed */}}
  const data=new Uint8Array(bytes);let off=0;
  for(const c of chunks){data.set(c,off);off+=c.length;}
  const parsed:unknown=JSON.parse(new TextDecoder().decode(data));
  if(typeof parsed!=="object"||parsed===null||Array.isArray(parsed))throw Error("Invalid companion response");
  return parsed as Record<string,unknown>;
}
/** Pairing stays in this temporary constructor closure; no persistence, logs or URL query. */
export function createLocalWhisperRecognizer(pair:string, deps:Dependencies=dependencies()){
  if(!validWhisperPair(pair))throw Error("Invalid local pairing code");
  const path=(action:"status"|"start"|"chunk"|"abort")=>BASE+"/stt/"+action;
  async function call(action:"status"|"start"|"chunk"|"abort", signal:AbortSignal, sid?:string, seq?:number, bytes?:ArrayBuffer){
    const headers:Record<string,string>={"X-Hush-Pairing":pair};
    if(sid!==undefined)headers["X-Hush-Session"]=sid;
    if(seq!==undefined){headers["X-Hush-Sequence"]=String(seq);headers["Content-Type"]="application/octet-stream";}
    // Chromium may omit Origin from privileged cross-origin GET. Use an empty POST
    // for readiness, so the companion can keep strict pinned-Origin authentication.
    let resp:Response;
    try{resp=await deps.fetch(path(action),{method:"POST",headers,body:bytes,
      signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",mode:"cors"});}
    catch{throw new LocalSpeechFailure(signal.aborted?"companion-timeout":"companion-network");}
    try{return await responseObject(resp);}catch(error){throw new LocalSpeechFailure(failureCode(error,"companion-protocol"));}
  }
  async function bounded(action:"status"|"abort",sid?:string){
    const c=new AbortController(),t=setTimeout(()=>c.abort(),4000);
    try{return await call(action,c.signal,sid);}finally{clearTimeout(t);}
  }
  // A new recognizer in the same approved session waits for its prior cleanup.
  let approvedEngine:Engine|undefined;
  let availabilityError="companion-not-ready";
  function abortSession(sid:string){localAbortTail=localAbortTail.then(()=>bounded("abort",sid)).catch(()=>{});return localAbortTail;}
  return class LocalWhisperRecognition{
    static readonly route="local-whisper" as const;
    static get lastError(){return availabilityError;}
    static async available(_opts:{langs:string[]}){
      try{
        const s=await bounded("status");
        approvedEngine=s.ready===true&&isLocalSpeechEngine(s.engine)&&s.sampleRate===RATE&&s.remote===false?s.engine:undefined;
        availabilityError="companion-not-ready";return approvedEngine?"available":"unavailable";
      }catch(error){approvedEngine=undefined;availabilityError=failureCode(error,"companion-network");return "unavailable";}
    }
    readonly route="local-whisper" as const;
    readonly processLocally=true;
    get engine(){return approvedEngine;}
    lang="en-US";continuous=true;interimResults=true;
    onaudiostart:(()=>void)|null=null;
    onresult:((event:{resultIndex:number;results:ArrayLike<Result>})=>void)|null=null;
    onerror:((event:{error:string})=>void)|null=null;
    onend:(()=>void)|null=null;
    onstatus:((status:Status)=>void)|null=null;
    private controller=new AbortController();
    private live=false;
    private sid="";
    private sequence=0;
    private stream?:MediaStream;
    private context?:AudioContext;
    private source?:MediaStreamAudioSourceNode;
    private processor?:ScriptProcessorNode;
    private muted?:GainNode;
    private pending:ArrayBuffer[]=[];
    private pumping=false;
    private clearAudio(){
      if(this.processor)this.processor.onaudioprocess=null;
      for(const node of [this.source,this.processor,this.muted])try{node?.disconnect();}catch{/* already disconnected */}
      this.source=undefined;this.processor=undefined;this.muted=undefined;
      if(this.stream){for(const t of this.stream.getTracks())try{t.stop();}catch{/* already stopped */}}
      this.stream=undefined;
      if(this.context){void this.context.close().catch(()=>{});this.context=undefined;}
      this.pending=[];
    }
    private release(){
      this.live=false;this.controller.abort();this.clearAudio();
      const sid=this.sid;this.sid="";
      if(sid)void abortSession(sid);
    }
    abort(){this.release();}
    stop(){this.release();this.onend?.();}
    private fail(code="companion-protocol"){if(!this.live)return;this.release();this.onerror?.({error:code});}
    start(){if(this.live||this.controller.signal.aborted)return;
      if(!approvedEngine){this.onerror?.({error:"local-companion-not-verified"});return;}
      this.live=true;void this.begin().catch(error=>this.fail(failureCode(error,"companion-protocol")));
    }
    private async acquireSession(){
      // Serialize startup across recognizers (including fresh approvals), and
      // await cleanup of an accepted /start even if cancellation occurred mid-request.
      const prior=localStartupTail;let release!:()=>void;
      localStartupTail=new Promise<void>(resolve=>{release=resolve;});
      try{
        await prior;await localAbortTail;if(!this.live)return;
        const startController=new AbortController(),to=setTimeout(()=>startController.abort(),15000);
        let started:Record<string,unknown>;
        try{started=await call("start",startController.signal);}finally{clearTimeout(to);}
        if(typeof started.session!=="string"||!/^[A-Za-z0-9_-]{16,128}$/.test(started.session)||started.sampleRate!==RATE)throw new LocalSpeechFailure("companion-protocol");
        if(!this.live){await abortSession(started.session);return;}
        this.sid=started.session;
      }finally{release();}
    }
    private async begin(){
      await this.acquireSession();if(!this.live||!this.sid)return;
      let stream:MediaStream;
      try{stream=await deps.getMedia();}catch(error){throw new LocalSpeechFailure(microphoneFailure(error));}
      if(!this.live){for(const t of stream.getTracks())t.stop();return;}
      this.stream=stream;
      let context:AudioContext;
      try{context=deps.audioContext();}catch{throw new LocalSpeechFailure("context-start");}
      this.context=context;
      if(context.sampleRate!==RATE)throw new LocalSpeechFailure("context-rate");
      let timeout:ReturnType<typeof setTimeout>|undefined;
      try{await Promise.race([context.resume(),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new LocalSpeechFailure("context-start")),5000);})]);}
      catch{throw new LocalSpeechFailure("context-start");}
      finally{clearTimeout(timeout);}
      if(!this.live)return;
      if(context.state&&context.state!=="running")throw new LocalSpeechFailure("context-start");
      try{
      this.source=context.createMediaStreamSource(stream);
      this.processor=context.createScriptProcessor(SAMPLES,1,1);
      this.muted=context.createGain();this.muted.gain.value=0;
      this.processor.onaudioprocess=e=>{
        if(!this.live)return;
        try{
          if(this.pending.length>=MAX_PENDING)throw new LocalSpeechFailure("speech-backlog");
          this.pending.push(pcm16(e.inputBuffer.getChannelData(0)));
          void this.pump();
        }catch(error){this.fail(failureCode(error,"context-graph"));}
      };
      for(const track of stream.getAudioTracks())track.addEventListener("ended",()=>this.fail("mic-ended"),{once:true});
      this.source.connect(this.processor);this.processor.connect(this.muted);this.muted.connect(context.destination);
      }catch{throw new LocalSpeechFailure("context-graph");}
      this.onaudiostart?.();
    }
    private async pump(){
      if(this.pumping||!this.live)return;this.pumping=true;
      try{
        while(this.live&&this.pending.length){
          const packet=this.pending.shift()!,seq=this.sequence++;
          const request=new AbortController(),onAbort=()=>request.abort();
          this.controller.signal.addEventListener("abort",onAbort,{once:true});
          const timer=setTimeout(()=>request.abort(),5000);
          let r:Record<string,unknown>;
          try{r=await call("chunk",request.signal,this.sid,seq,packet);}
          finally{clearTimeout(timer);this.controller.signal.removeEventListener("abort",onAbort);}
          if(!this.live)return;
          if(r.seq!==seq||typeof r.final!=="boolean"||typeof r.text!=="string"||typeof r.transcribing!=="boolean"||typeof r.speech!=="boolean"||
            (r.warning!==undefined&&typeof r.warning!=="string")||(!r.final&&r.text!=="")||Array.from(r.text).length>2000||
            (r.partial!==undefined&&(typeof r.partial!=="string"||Array.from(r.partial).length>2000||r.final)))throw Error("Invalid speech receipt");
          if(r.warning!==undefined){
            // Never display arbitrary backend diagnostics. A failed phrase has no action.
            if(r.final||r.text||r.partial)throw Error("Ambiguous decode receipt");
            this.onstatus?.({warning:true,transcribing:r.transcribing,speech:r.speech});
          }else{
            this.onstatus?.({transcribing:r.transcribing,speech:r.speech});
            if(r.final&&r.text.trim())this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:r.text}}]});
            else if(this.interimResults&&typeof r.partial==="string")this.onresult?.({resultIndex:0,results:[{isFinal:false,0:{transcript:r.partial}}]});
          }
        }
      }catch(error){this.fail(failureCode(error,"companion-protocol"));}finally{this.pumping=false;}
    }
  };
}
