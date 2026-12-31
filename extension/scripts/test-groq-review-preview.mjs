import assert from "node:assert/strict";
import {build} from "esbuild";
const load=async enabled=>{
  const b=await build({stdin:{contents:"export * from './src/task/groqReviewPreview'",resolveDir:process.cwd(),loader:"ts"},define:{__HUSH_GROQ_REVIEW_PREVIEW__:String(enabled)},bundle:true,write:false,platform:"node",format:"esm"});
  return import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));
};
const M=await load(true), off=await load(false);
const {GroqReviewPreview,GROQ_REVIEW_CONSENT:CONSENT,GROQ_REVIEW_ROUTE:ROUTE,GROQ_REVIEW_MODEL:MODEL,requestGroqReviewPermission,extractGroqReviewText,groqReviewEdition}=M;
const PAIR="synthetic_pair_reference_01", SID="synthetic_session_reference_01";
const ACK={route:ROUTE,model:MODEL,consent:CONSENT,freeTierConfirmed:true,previewOnly:true};
const BUDGET={requestsRemaining:5,billedSecondsRemaining:50};
const STATUS={ready:true,engine:"Groq Whisper preview",model:MODEL,route:ROUTE,sampleRate:16000,remote:true,reviewOnly:true,requiresConsent:true,consent:CONSENT,...BUDGET};
const START={session:SID,sampleRate:16000,remote:true,reviewOnly:true,model:MODEL};
const receipt=(seq,fields={})=>({seq,final:false,text:"",reviewOnly:true,reviewFinal:false,reviewText:"",transcribing:false,speech:false,...BUDGET,...fields});
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
const tick=()=>new Promise(r=>setTimeout(r,0));
const settle=async()=>{for(let k=0;k<4;k++)await tick();};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const signal=new Float32Array(4096);signal[0]=-1;signal[1]=.5;
class Visible extends EventTarget{visibilityState="visible";hide(){this.visibilityState="hidden";this.dispatchEvent(new Event("visibilitychange"));}}
function fixture(Ctor=GroqReviewPreview,dictation=false){
 const calls=[],packets=[],tracks=[],contexts=[],states=[],reviews=[],errors=[],replies=[];let medias=0;
 const visibility=new Visible(),page=new EventTarget();let status=STATUS,started=START,chunkWait,mediaWait;
 const block=(value)=>value instanceof Promise?value:response(value);
 const node=()=>({connect(){},disconnect(){this.disconnected=true;}});
 const deps={visibility,page,
  async fetch(url,opts){
   calls.push({url,...opts});assert(url.startsWith("http://127.0.0.1:8879/stt/"));assert(!url.includes(PAIR));assert.equal(opts.headers["X-Hush-Pairing"],PAIR);assert.equal(opts.headers.Origin,undefined);assert.equal(opts.method,"POST");assert.equal(opts.mode,"cors");assert.equal(opts.cache,"no-store");assert.equal(opts.credentials,"omit");assert.equal(opts.redirect,"error");assert.equal(opts.referrerPolicy,"no-referrer");
   if(url.endsWith("/status")){assert.equal(opts.body,undefined);return block(status);}
   if(url.endsWith("/start")){assert.equal(opts.headers["Content-Type"],"application/json");assert.deepEqual(JSON.parse(opts.body),ACK);return block(started);}
   assert.equal(opts.headers["X-Hush-Session"],SID);
   if(url.endsWith("/abort")){assert.equal(opts.body,undefined);return response({text:""});}
   assert(url.endsWith("/chunk"));assert.equal(opts.headers["Content-Type"],"application/octet-stream");assert.equal(opts.body.byteLength,8192);assert.equal(new DataView(opts.body).getInt16(0,true),-32768);assert.equal(new DataView(opts.body).getInt16(2,true),16384);assert.equal(opts.headers["X-Hush-Sequence"],String(packets.length));packets.push(opts);
   if(chunkWait)return chunkWait;
   return response(replies.shift()||receipt(packets.length-1));
  },
  async getMedia(){medias++;if(mediaWait)await mediaWait;const track={stopped:false,stop(){this.stopped=true;},addEventListener(_type,fn){this.ended=fn;}};tracks.push(track);return{getTracks:()=>[track],getAudioTracks:()=>[track]};},
  audioContext(){const processor=node(),context={sampleRate:16000,state:"running",resume:async()=>{},createMediaStreamSource:node,createScriptProcessor:(n,i,o)=>(assert.deepEqual([n,i,o],[4096,1,1]),processor),createGain:()=>({...node(),gain:{value:1}}),destination:{},close:async()=>{context.closed=true;},processor};contexts.push(context);return context;}
 };
 const preview=new Ctor(PAIR,{onState:(state,b)=>states.push({state,b}),onReviewText:r=>{assert(tracks.every(t=>t.stopped),"mic MUST stop before a review callback");reviews.push(r);},onError:e=>errors.push(e)},deps,dictation);
 return {preview,deps,calls,packets,tracks,contexts,states,reviews,errors,replies,visibility,page,medias:()=>medias,
   setStatus:v=>status=v,setStart:v=>started=v,setChunk:v=>chunkWait=v,setMedia:v=>mediaWait=v,
   audio:()=>contexts.at(-1)?.processor.onaudioprocess?.({inputBuffer:{getChannelData:()=>signal}})};
}
assert(groqReviewEdition);assert(!off.groqReviewEdition);
let permission=[];globalThis.chrome={permissions:{request:async args=>(permission.push(args),true)}};
assert(!await off.requestGroqReviewPermission());assert.deepEqual(permission,[]);assert(await requestGroqReviewPermission());assert.deepEqual(permission,[{origins:["http://127.0.0.1/*"]}]);
assert.deepEqual(extractGroqReviewText("Hey, Hush, fill, Subject with A, B."),{transcript:"Hey, Hush, fill, Subject with A, B.",command:"fill Subject with A, B."});
for(const text of ["Hushed fill Subject with A","Push fill Subject with A","Please Hush fill Subject with A","Hush","Hush.","I said Hush fill Subject with A"])assert.equal(extractGroqReviewText(text),undefined);
{
 const f=fixture(off.GroqReviewPreview);await f.preview.start(ACK);assert.deepEqual(f.errors,["preview-consent"]);assert.equal(f.calls.length,0);assert.equal(f.medias(),0);
}
for(const ack of [{...ACK,freeTierConfirmed:false},{...ACK,consent:"yes"},{...ACK,model:"other"},{...ACK,previewOnly:false},{...ACK,extra:true},undefined]){
 const f=fixture();await f.preview.start(ack);assert.deepEqual(f.errors,["preview-consent"]);assert.equal(f.calls.length,0);assert.equal(f.medias(),0);
}
for(const status of [{...STATUS,remote:false},{...STATUS,model:"whisper-large-v3"},{...STATUS,reviewOnly:false},{...STATUS,consent:"different"},{...STATUS,ready:false},{...STATUS,route:"local-whisper"},{...STATUS,requestsRemaining:0,billedSecondsRemaining:0}]){
 const f=fixture();f.setStatus(status);await f.preview.start(ACK);assert.equal(f.calls.length,1);assert.equal(f.medias(),0);assert.equal(f.errors.length,1);
}
{
 const f=fixture();await f.preview.start(ACK);assert.deepEqual(f.calls.map(c=>c.url.split("/").at(-1)),["status","start"]);assert.equal(f.medias(),1);assert.equal(f.states.at(-1).state,"listening");
 f.replies.push(receipt(0,{transcribing:true,speech:true}));f.audio();await settle();assert.deepEqual(f.reviews,[]);assert.equal(f.states.at(-1).state,"transcribing");
 f.replies.push(receipt(1,{warning:"arbitrary private backend diagnostic"}));f.audio();await settle();assert.equal(f.states.at(-1).state,"repeat");assert(!JSON.stringify(f.states).includes("diagnostic"));
 f.replies.push(receipt(2,{reviewFinal:true,reviewText:"Hey, Hush, fill, Subject with Review Notes.",stopped:true,requestsRemaining:4,billedSecondsRemaining:40}));f.audio();await settle();assert.deepEqual(f.reviews,[{transcript:"Hey, Hush, fill, Subject with Review Notes.",command:"fill Subject with Review Notes."}]);assert.equal(f.states.at(-1).state,"review");assert(f.tracks[0].stopped);assert(f.contexts[0].closed);assert(f.calls.some(c=>c.url.endsWith("/abort")));
 f.audio();await settle();assert.equal(f.packets.length,3);assert.equal(f.reviews.length,1);await f.preview.start(ACK);assert.deepEqual(f.errors,["preview-new-consent-required"]);
}
{
 const f=fixture(GroqReviewPreview,true);assert.equal(f.medias(),0);await f.preview.start(ACK);
 f.replies.push(receipt(0,{reviewFinal:true,reviewText:"Fill Feedback with Great session",stopped:true,requestsRemaining:4,billedSecondsRemaining:40}));f.audio();await settle();
 assert.deepEqual(f.reviews,[{transcript:"Fill Feedback with Great session",command:"Fill Feedback with Great session"}]);assert(f.tracks[0].stopped);assert.equal(f.packets.length,1);
}
for(const text of ["Hushed fill feedback with nice design","Please fill feedback with nice design","Hush"]){
 const f=fixture();await f.preview.start(ACK);f.replies.push(receipt(0,{reviewFinal:true,reviewText:text,stopped:true,requestsRemaining:4,billedSecondsRemaining:40}));f.audio();await settle();assert.equal(f.states.at(-1).state,"no-wake");assert.deepEqual(f.reviews,[]);assert(f.tracks[0].stopped);assert.equal(f.packets.length,1);
}
for(const bad of [{final:true,text:"Hush fill Subject with Wrong"},{partial:"Hush fill Subject"},{reviewFinal:false,reviewText:"Hush fill Subject with Wrong"},{reviewFinal:true,reviewText:""},{reviewFinal:true,reviewText:"Hush fill Subject with A",warning:"fail",stopped:true},{reviewFinal:true,reviewText:"Hush fill Subject with A"},{reviewFinal:true,reviewText:"Hush fill Subject with A",stopped:true,transcribing:true},{reviewOnly:false},{seq:99},{requestsRemaining:6,billedSecondsRemaining:60}]){
 const f=fixture();await f.preview.start(ACK);f.replies.push(receipt(0,bad));f.audio();await settle();assert.deepEqual(f.errors,["preview-protocol"]);assert.deepEqual(f.reviews,[]);assert(f.tracks[0].stopped);assert(f.calls.some(c=>c.url.endsWith("/abort")));
}
{
 const f=fixture();await f.preview.start(ACK);f.replies.push(receipt(0,{reviewFinal:true,reviewText:"Hush download page text.",requestsRemaining:0,billedSecondsRemaining:0,stopped:true}));f.audio();await settle();assert.equal(f.reviews[0].command,"download page text.");assert(f.tracks[0].stopped);
}
for(const stop of [f=>f.preview.stop(),f=>f.visibility.hide(),f=>f.page.dispatchEvent(new Event("pagehide")),f=>f.tracks[0].ended()]){
 const f=fixture(),late=deferred();await f.preview.start(ACK);f.setChunk(late.promise);f.audio();await tick();stop(f);assert(f.tracks[0].stopped);assert(f.packets[0].signal.aborted);late.resolve(response(receipt(0,{reviewFinal:true,reviewText:"Hush fill Subject with LATE",stopped:true})));await settle();assert.deepEqual(f.reviews,[]);assert.equal(f.packets.length,1);assert(f.calls.some(c=>c.url.endsWith("/abort")));
}
{
 const f=fixture();f.visibility.hide();await f.preview.start(ACK);assert.equal(f.calls.length,0);assert.deepEqual(f.errors,["preview-consent"]);
}
{
 const f=fixture(),slow=deferred(),next=fixture();f.setStart(slow.promise);const starting=f.preview.start(ACK);await settle();assert(f.calls.some(c=>c.url.endsWith("/start")));f.preview.stop();const following=next.preview.start(ACK);await settle();assert(!next.calls.some(c=>c.url.endsWith("/start")));slow.resolve(response(START));await Promise.all([starting,following]);assert(f.calls.some(c=>c.url.endsWith("/abort")));assert.equal(f.medias(),0);assert.equal(next.medias(),1);next.preview.stop();await settle();
}
{
 const f=fixture(),slow=deferred();f.setMedia(slow.promise);const work=f.preview.start(ACK);await settle();assert.equal(f.medias(),1);f.preview.stop();slow.resolve();await work;assert(f.tracks[0].stopped);assert.equal(f.packets.length,0);assert.deepEqual(f.reviews,[]);
}
{
 const f=fixture(),slow=deferred();await f.preview.start(ACK);f.setChunk(slow.promise);for(let i=0;i<12;i++)f.audio();assert(f.tracks[0].stopped);assert.deepEqual(f.errors,["preview-backlog"]);assert(f.packets.length<=1);slow.resolve(response(receipt(0)));await settle();assert.deepEqual(f.reviews,[]);
}
{
 const f=fixture();f.deps.authorize=async()=>false;await f.preview.start(ACK);assert.equal(f.medias(),0);assert.equal(f.calls.length,0);assert.deepEqual(f.errors,["preview-protected-or-unverified-page"]);
}
{
 const f=fixture();let safe=true;f.deps.authorize=async()=>safe;await f.preview.start(ACK);assert.equal(f.medias(),1);safe=false;f.audio();await settle();assert.equal(f.packets.length,0);assert(f.tracks[0].stopped);assert.deepEqual(f.errors,["preview-protected-or-unverified-page"]);
}
console.log("PASS development-only consent, exact paired review transport, fixed model/route/origin, PCM sequences, explicit wake and exact punctuation, final-only review, bounded queues, no dispatch/fallback, Stop/Silent/pagehide/visibility/mic disconnect, start/mic/response cancellation races, quota and malformed receipt gates (all mock audio/HTTP).");
