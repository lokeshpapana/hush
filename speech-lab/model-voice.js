/* Private preview adapter. Real microphone PCM -> local Vosk model, never online. */
(()=>{
 const status=document.getElementById("voice-status");
 const initial=async()=>{const r=await fetch("/stt/status",{cache:"no-store"});if(!r.ok)throw Error("Local speech model is unavailable");const d=await r.json();if(!d.ready||d.engine!=="Vosk offline")throw Error("Local speech model not ready");return d;};
 class ModelSpeech{
  static async available(){try{await initial();return "available"}catch{return "unavailable"}}
  constructor(){this.generation=0;this.state="idle";this.seq=0;this.waiting=0;this.chain=Promise.resolve();this.local=false}
  get processLocally(){return this.local}set processLocally(v){this.local=v===true}
  async request(path,body,session,seq){
   const h={"X-Hush-Token":this.token};
   if(session)h["X-Hush-Session"]=session;
   if(seq!==undefined){h["X-Hush-Sequence"]=String(seq);h["Content-Type"]="application/octet-stream"}
   const r=await fetch("/stt/"+path,{method:"POST",headers:h,body,cache:"no-store"});
   const d=await r.json();if(!r.ok)throw Error(d.error||"Local speech failed");return d;
  }
  clearInput(){
   this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;
   try{this.node?.disconnect();this.source?.disconnect();this.sink?.disconnect();}catch{}
   this.ctx?.close().catch(()=>{});this.ctx=null;
  }
  async start(){
   if(!this.local||this.state!=="idle")throw Error("Local-only speech required");
   const g=++this.generation;this.state="starting";this.seq=0;this.waiting=0;this.chain=Promise.resolve();
   try{
    status.textContent="Loading optional offline Vosk speech model; no internet audio.";
    const info=await initial();if(this.generation!==g)return;this.token=info.token;
    const result=await this.request("start");
    if(this.generation!==g){await this.request("abort",undefined,result.session).catch(()=>{});return}
    this.sid=result.session;
    const s=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    if(this.generation!==g){s.getTracks().forEach(t=>t.stop());return}
    this.stream=s;this.ctx=new AudioContext({sampleRate:16000});await this.ctx.resume();
    if(this.generation!==g)return;
    if(this.ctx.sampleRate!==16000)throw Error("Cannot obtain 16 kHz local speech input");
    this.source=this.ctx.createMediaStreamSource(s);this.node=this.ctx.createScriptProcessor(4096,1,1);this.sink=this.ctx.createGain();this.sink.gain.value=0;
    this.source.connect(this.node);this.node.connect(this.sink);this.sink.connect(this.ctx.destination);this.state="active";
    this.node.onaudioprocess=e=>{
     if(this.generation!==g||this.state!=="active")return;
     if(this.waiting>=6){this.fail("Model cannot keep up with live microphone input");return}
     const f=e.inputBuffer.getChannelData(0),pcm=new Int16Array(f.length);let peak=0;
     for(let i=0;i<f.length;i++){const v=Math.max(-1,Math.min(1,f[i]));peak=Math.max(peak,Math.abs(v));pcm[i]=Math.round(v*32767)}
     status.textContent="Offline speech model · input peak "+(peak?Math.round(20*Math.log10(peak))+" dBFS":"silent");
     const seq=this.seq++;this.waiting++;this.chain=this.chain.then(async()=>{
      if(this.generation!==g||this.state==="idle")return;
      const out=await this.request("chunk",pcm,this.sid,seq);
      if(this.generation===g&&out.text)this.onresult?.({resultIndex:0,results:[{isFinal:out.final,0:{transcript:out.text}}]});
     }).catch(()=>{if(this.generation===g)this.fail("Local speech model disconnected or too slow");}).finally(()=>{if(this.generation===g)this.waiting--});
    };
    this.onaudiostart?.();this.onstart?.();
   }catch(err){if(this.generation===g)this.fail(err?.message||"Could not start local model")}
  }
  fail(message){status.textContent=message;const cb=this.onerror;this.abort();cb?.({error:"local-model-failure"});}
  stop(){
   if(this.state==="idle")return;
   if(this.state==="starting"){this.abort();if(status)status.textContent="Local mic off.";this.onend?.();return;}
   const g=this.generation,sid=this.sid;this.state="finishing";this.clearInput();
   this.chain.then(async()=>{
    if(this.generation!==g||!sid)return;
    const out=await this.request("stop",undefined,sid);
    if(this.generation===g&&out.text)this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:out.text}}]})
   }).then(()=>{if(this.generation===g){this.state="idle";this.sid=null;status.textContent="Local mic off.";this.onend?.()}}).catch(()=>{if(this.generation===g){this.state="idle";this.sid=null;status.textContent="Local mic off; final speech could not be completed.";this.onerror?.({error:"local-model-stop-failed"});this.onend?.()}})
  }
  abort(){const sid=this.sid;this.generation++;this.state="idle";this.sid=null;this.clearInput();if(sid)this.request("abort",undefined,sid).catch(()=>{});}
 }
 for(const name of ["SpeechRecognition","webkitSpeechRecognition"])Object.defineProperty(window,name,{value:ModelSpeech,configurable:true});
 if(status)status.textContent="Optional offline Vosk model. Click Listen to activate the microphone.";
})();
