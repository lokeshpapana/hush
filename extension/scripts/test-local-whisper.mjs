import assert from "node:assert/strict";
import {build} from "esbuild";
const bundled=await build({stdin:{contents:"export * from './src/task/localWhisper'; export {ListeningSession,localRecognizer} from './src/task/voice'; export {enableMicrophone,microphoneFailure} from './src/mic-permission/permission';",resolveDir:process.cwd(),loader:"ts"},define:{__HUSH_LOCAL_WHISPER_COMPANION__:"true"},bundle:true,write:false,platform:"node",format:"esm"});
const {createLocalWhisperRecognizer,requestLocalWhisperPermission,pcm16,validWhisperPair,localRecognizer,ListeningSession,localWhisperEdition,localSpeechNotice,enableMicrophone,microphoneFailure}=await import("data:text/javascript;base64,"+Buffer.from(bundled.outputFiles[0].text).toString("base64"));
const tick=()=>new Promise(r=>setTimeout(r,0));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const PAIR="synthetic_pair_reference_01", SID="synthetic_session_reference";
assert(localWhisperEdition);assert(validWhisperPair(PAIR));assert(!validWhisperPair("short"));
assert.throws(()=>createLocalWhisperRecognizer("invalid",{}),/Invalid/);
let permissions=[];
globalThis.chrome={permissions:{request:async details=>(permissions.push(details),true)}};
assert.deepEqual(permissions,[]);assert(await requestLocalWhisperPermission());assert.deepEqual(permissions,[{origins:["http://127.0.0.1/*"]}]);
const signal=new Float32Array(4096);signal[0]=-1;signal[1]=1;signal[2]=NaN;signal[3]=2;
const data=pcm16(signal);assert.equal(data.byteLength,8192);const view=new DataView(data);
assert.deepEqual([view.getInt16(0,true),view.getInt16(2,true),view.getInt16(4,true),view.getInt16(6,true)],[-32768,32767,0,32767]);
assert.throws(()=>pcm16(new Float32Array(4095)));
const makeResponse=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
function fixture(){
 let calls=[], packets=[], medias=0, tracks=[], contexts=[], results=[], resultFlags=[], warnings=[], replies=[], active=0, failures=0, errorCodes=[];
 let status={ready:true,engine:"Whisper base offline",sampleRate:16000,remote:false};
 let startResponse,chunkResponse;
 const node=()=>({connect(){},disconnect(){this.disconnected=true;}});
 const deps={
  async fetch(url,opts){calls.push({url,method:opts.method,headers:opts.headers,body:opts.body,signal:opts.signal});assert(url.startsWith("http://127.0.0.1:8878/stt/"));assert(!url.includes(PAIR));assert.equal(opts.headers["X-Hush-Pairing"],PAIR);assert.equal(opts.redirect,"error");assert.equal(opts.credentials,"omit");assert.equal(opts.mode,"cors");assert.equal(opts.method,"POST");assert.equal(opts.headers.Origin,undefined);
    if(url.endsWith("/status")){assert.equal(opts.body,undefined);assert.equal(opts.headers["X-Hush-Session"],undefined);return makeResponse(status);}
    if(url.endsWith("/start"))return startResponse?await startResponse:makeResponse({session:SID,sampleRate:16000});
    if(url.endsWith("/abort"))return makeResponse({text:""});
    assert(url.endsWith("/chunk"));assert.equal(opts.headers["X-Hush-Session"],SID);assert.equal(opts.headers["Content-Type"],"application/octet-stream");assert.equal(opts.body.byteLength,8192);
    packets.push(opts);return chunkResponse?await chunkResponse:makeResponse(replies.shift()||{seq:Number(opts.headers["X-Hush-Sequence"]),final:false,text:"",transcribing:false,speech:false});
  },
  async getMedia(){medias++;const track={stop(){this.stopped=true},addEventListener(_name,cb){this.ended=cb}};tracks.push(track);return {getTracks:()=>[track],getAudioTracks:()=>[track]};},
  audioContext(){const processor=node();const context={sampleRate:16000,resume:async()=>{},createMediaStreamSource:node,createScriptProcessor:(size,a,b)=>(assert.deepEqual([size,a,b],[4096,1,1]),processor),createGain:()=>({...node(),gain:{value:1}}),destination:{},close:async()=>{context.closed=true;},processor};contexts.push(context);return context;}
 };
 const Ctor=createLocalWhisperRecognizer(PAIR,deps),r=new Ctor();
 r.onaudiostart=()=>active++;r.onresult=e=>{results.push(e.results[0][0].transcript);resultFlags.push(e.results[0].isFinal);};r.onstatus=s=>warnings.push(s);r.onerror=e=>{failures++;errorCodes.push(e.error);};
 return {Ctor,r,deps,calls,packets,tracks,contexts,results,resultFlags,warnings,replies,errorCodes,setStatus:v=>status=v,setStart:v=>startResponse=v,setChunk:v=>chunkResponse=v,medias:()=>medias,active:()=>active,failures:()=>failures,
   audio:()=>contexts.at(-1).processor.onaudioprocess?.({inputBuffer:{getChannelData:()=>signal}})};
}
const f=fixture();
assert.equal(localRecognizer({SpeechRecognition:f.Ctor}),undefined);
assert.equal(f.calls.length,0);assert.equal(f.medias(),0);
assert.equal(await f.Ctor.available({langs:["en-US"]}),"available");assert.equal(f.medias(),0);
f.setStatus({ready:true,engine:"Whisper base offline",sampleRate:16000,remote:true});
assert.equal(await f.Ctor.available({langs:["en-US"]}),"unavailable");
f.setStatus({ready:true,engine:"Unverified other model",sampleRate:16000,remote:false});assert.equal(await f.Ctor.available({langs:["en-US"]}),"unavailable");
f.setStatus({ready:true,engine:"Zipformer streaming offline",sampleRate:16000,remote:false});assert.equal(await f.Ctor.available({langs:["en-US"]}),"available");
assert.equal(f.r.engine,"Zipformer streaming offline");
f.r.start();await tick();assert.equal(f.medias(),1);assert.equal(f.active(),1);
f.replies.push({seq:0,final:false,text:"",transcribing:true,speech:false,warning:"backend detail must not display"});f.audio();await tick();
assert.deepEqual(f.results,[]);assert.equal(f.warnings.at(-1).warning,true);
f.replies.push({seq:1,final:false,text:"",partial:"Hush. Fill Subject",transcribing:true,speech:true});f.audio();await tick();
f.replies.push({seq:2,final:true,text:"Hush. Fill Subject with A, B.",transcribing:false,speech:false});f.audio();await tick();assert.deepEqual(f.results,["Hush. Fill Subject","Hush. Fill Subject with A, B."]);assert.deepEqual(f.resultFlags,[false,true]);
f.r.abort();await tick();assert(f.tracks[0].stopped);assert(f.contexts[0].closed);assert(f.calls.at(-1).url.endsWith("/abort"));assert.equal(f.calls.at(-1).headers["X-Hush-Session"],SID);
assert.deepEqual(f.packets.map(x=>x.headers["X-Hush-Sequence"]),["0","1","2"]);
const late=fixture();let resolveStart;late.setStart(new Promise(r=>resolveStart=r));await late.Ctor.available({langs:["en-US"]});late.r.start();await tick();late.r.abort();resolveStart(makeResponse({session:SID,sampleRate:16000}));await tick();assert.equal(late.medias(),0);assert(late.calls.at(-1).url.endsWith("/abort"));
const malformed=fixture();await malformed.Ctor.available({langs:["en-US"]});malformed.r.start();await tick();malformed.replies.push({seq:9,final:true,text:"Never dispatch",transcribing:false,speech:false});malformed.audio();await tick();assert.equal(malformed.failures(),1);assert.deepEqual(malformed.results,[]);assert(malformed.tracks[0].stopped);
const overloaded=fixture();await overloaded.Ctor.available({langs:["en-US"]});overloaded.r.start();await tick();let resolveChunk;overloaded.setChunk(new Promise(r=>resolveChunk=r));for(let i=0;i<10;i++)overloaded.audio();assert.equal(overloaded.failures(),1);assert(overloaded.tracks[0].stopped);assert.equal(overloaded.packets.length,1);resolveChunk(makeResponse({seq:0,final:true,text:"Stale",transcribing:false,speech:false}));await tick();assert.deepEqual(overloaded.results,[]);
let localChecks=0,commands=[],notices=[],created=[];
const good=fixture(),bad=fixture();bad.setStatus({ready:false});
const makeSession=()=>new ListeningSession((state,notice)=>notices.push({state,notice}),()=>assert.fail(),()=>{localChecks++;return undefined;},1000,500,5,t=>commands.push(t),5,()=>undefined,pair=>{assert.equal(pair,PAIR);const Ctor=good.Ctor;return class extends Ctor{constructor(){super();created.push(this);}};});
const session=makeSession();
await session.start("en-US",true,{route:"local-whisper",confirmed:false,pairingCode:PAIR});assert.equal(created.length,0);assert.equal(localChecks,0);
await session.start("en-US",true,{route:"local-whisper",confirmed:true,pairingCode:PAIR});await tick();assert.equal(created.length,1);assert.equal(localChecks,0);
created[0].onresult({resultIndex:0,results:[{isFinal:false,0:{transcript:"Hush. Fill Subject with Partial"}}]});await wait(15);assert.deepEqual(commands,[]);
created[0].onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:"Hush. Fill Subject with Failed"}}]});created[0].onstatus({warning:true,transcribing:false,speech:false});await wait(15);assert.deepEqual(commands,[]);assert.match(notices.at(-1).notice,/repeat your command/);
created[0].onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:"Hush. Fill Subject with Valid"}}]});await wait(15);assert.deepEqual(commands,["Fill Subject with Valid"]);session.stop();await tick();assert(good.tracks.at(-1).stopped);assert.equal(localChecks,0);
// Production paired-model final event: no native 350ms penalty, no partial action,
 // exactly one dispatched work-item for each confirmed final.
let fastCommands=[],fastReady,fastInstances=[];
const fast=fixture();
const paced=new ListeningSession((state,notice)=>{if(state==="listening")fastReady=true;},()=>assert.fail(),()=>undefined,1000,800,5,t=>fastCommands.push(t),undefined,()=>undefined,pair=>class extends fast.Ctor{constructor(){super();fastInstances.push(this);}});
await paced.start("en-US",true,{route:"local-whisper",confirmed:true,pairingCode:PAIR});await tick();assert(fastReady);
fastInstances[0].onresult({resultIndex:0,results:[{isFinal:false,0:{transcript:"Hush. Fill Subject with Fast"}}]});await wait(120);assert.deepEqual(fastCommands,[]);
let scheduled;const realTimer=globalThis.setTimeout;
try{
 globalThis.setTimeout=(callback,ms,...args)=>{if(ms<=350){scheduled={callback,ms,args};return realTimer(()=>{},1000);}return realTimer(callback,ms,...args);};
 fastInstances[0].onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:"Hush. Fill Subject with Fast"}}]});
}finally{globalThis.setTimeout=realTimer;}
assert(scheduled);assert(scheduled.ms<=50,"Paired final timer must be 50ms or less");assert.deepEqual(fastCommands,[]);
scheduled.callback(...scheduled.args);assert.deepEqual(fastCommands,["Fill Subject with Fast"]);
await wait(100);assert.equal(fastCommands.length,1);paced.stop();
console.log("PASS paired model final debounce ≤50ms, no interim dispatch or duplicate work item.");
console.log("Local companion: exact optional permission, paired fixed localhost only, PCM boundary, sequence/receipt, warning recovery, abort/race/backlog, no fallback/credential persistence and hands-free command fencing passed (synthetic).");

// New approved recognizer may not start while old /start is unresolved.
const old=fixture(),next=fixture();let resolveOld;
old.setStart(new Promise(r=>resolveOld=r));
assert.equal(await old.Ctor.available({langs:["en-US"]}),"available");old.r.start();await tick();old.r.abort();
assert.equal(await next.Ctor.available({langs:["en-US"]}),"available");next.r.start();await tick();
assert(!next.calls.some(c=>c.url.endsWith("/start")));
resolveOld(makeResponse({session:SID,sampleRate:16000}));await tick();await tick();
assert(old.calls.some(c=>c.url.endsWith("/abort")));assert(next.calls.some(c=>c.url.endsWith("/start")));assert.equal(old.medias(),0);next.r.abort();await tick();
// Sanitized permission helper stops every track on success and never forwards raw error.
let helperRequests=0,helperStops=0;
assert.equal(await enableMicrophone(async()=>{helperRequests++;return{getAudioTracks:()=>[{}],getTracks:()=>[{stop(){helperStops++;}},{stop(){helperStops++;}}]};}),"ready");
assert.equal(helperRequests,1);assert.equal(helperStops,2);
assert.equal(await enableMicrophone(async()=>{helperRequests++;throw Error("unseen")},()=>false),"mic-unavailable");assert.equal(helperRequests,1);
assert.equal(await enableMicrophone(async()=>{throw {name:"NotAllowedError",message:"private detail"};}),"mic-denied");
assert(!localSpeechNotice("private raw message").includes("private raw message"));
assert.equal(microphoneFailure({name:"NotFoundError"}),"mic-missing");
assert.equal(microphoneFailure({name:"NotReadableError"}),"mic-busy");
const micFail=fixture();micFail.deps.getMedia=async()=>{throw {name:"NotAllowedError",message:"private raw device name"};};
await micFail.Ctor.available({langs:["en-US"]});micFail.r.start();await tick();await tick();assert.deepEqual(micFail.errorCodes,["mic-denied"]);assert(micFail.calls.some(c=>c.url.endsWith("/abort")));
const sampleFail=fixture();sampleFail.deps.audioContext=()=>({sampleRate:48000,close:async()=>{}});
await sampleFail.Ctor.available({langs:["en-US"]});sampleFail.r.start();await tick();await tick();assert.deepEqual(sampleFail.errorCodes,["context-rate"]);assert(sampleFail.tracks[0].stopped);
console.log("PASS serialized accepted-start cleanup, permission-only track shutdown, exact sanitized microphone/context error codes.");
