/** Explicit local companion only. No native SpeechRecognition replacement, cloud route or fallback. */
const BASE="http://127.0.0.1:8878";
export const LOCAL_WHISPER_ORIGIN="http://127.0.0.1/*";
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
  if(!resp.ok||resp.redirected||!resp.body)throw Error("Local companion unavailable");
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
    const resp=await deps.fetch(path(action),{method:"POST",headers,body:bytes,
      signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",mode:"cors"});
    return responseObject(resp);
  }
  async function bounded(action:"status"|"abort",sid?:string){
    const c=new AbortController(),t=setTimeout(()=>c.abort(),4000);
    try{return await call(action,c.signal,sid);}finally{clearTimeout(t);}
  }
  // A new recognizer in the same approved session waits for its prior cleanup.
  let abortQueue:Promise<unknown>=Promise.resolve();
  let approvedEngine:Engine|undefined;
  function abortSession(sid:string){abortQueue=abortQueue.then(()=>bounded("abort",sid)).catch(()=>{});return abortQueue;}
  return class LocalWhisperRecognition{
    static readonly route="local-whisper" as const;
    static async available(_opts:{langs:string[]}){
      try{
        const s=await bounded("status");
        approvedEngine=s.ready===true&&isLocalSpeechEngine(s.engine)&&s.sampleRate===RATE&&s.remote===false?s.engine:undefined;
        return approvedEngine?"available":"unavailable";
      }catch{approvedEngine=undefined;return "unavailable";}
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
    private fail(){if(!this.live)return;this.release();this.onerror?.({error:"local-companion-failed"});}
    start(){if(this.live||this.controller.signal.aborted)return;
      if(!approvedEngine){this.onerror?.({error:"local-companion-not-verified"});return;}
      this.live=true;void this.begin().catch(()=>this.fail());
    }
    private async begin(){
      // Obtain authenticated session before microphone access. If cancelled while /start
      // is in flight, retain its returned session only long enough to abort it.
      await abortQueue;
      if(!this.live)return;
      const startController=new AbortController(),to=setTimeout(()=>startController.abort(),15000);
      let started:Record<string,unknown>;
      try{started=await call("start",startController.signal);}finally{clearTimeout(to);}
      if(typeof started.session!=="string"||!/^[A-Za-z0-9_-]{16,128}$/.test(started.session)||started.sampleRate!==RATE)throw Error("Invalid session");
      if(!this.live){void abortSession(started.session);return;}
      this.sid=started.session;
      const stream=await deps.getMedia();
      if(!this.live){for(const t of stream.getTracks())t.stop();return;}
      this.stream=stream;
      const context=deps.audioContext();this.context=context;
      if(context.sampleRate!==RATE)throw Error("Audio sample rate mismatch");
      await context.resume();
      if(!this.live)return;
      this.source=context.createMediaStreamSource(stream);
      this.processor=context.createScriptProcessor(SAMPLES,1,1);
      this.muted=context.createGain();this.muted.gain.value=0;
      this.processor.onaudioprocess=e=>{
        if(!this.live)return;
        try{
          if(this.pending.length>=MAX_PENDING)throw Error("Speech backlog");
          this.pending.push(pcm16(e.inputBuffer.getChannelData(0)));
          void this.pump();
        }catch{this.fail();}
      };
      for(const track of stream.getAudioTracks())track.addEventListener("ended",()=>this.fail(),{once:true});
      this.source.connect(this.processor);this.processor.connect(this.muted);this.muted.connect(context.destination);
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
      }catch{this.fail();}finally{this.pumping=false;}
    }
  };
}
