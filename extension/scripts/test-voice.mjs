import assert from "node:assert/strict";
import { build } from "esbuild";
const built=await build({entryPoints:["src/task/voice.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {VoiceInput,localRecognizer,ListeningSession}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
let requests=[], instances=[], captured=[], status=[];
class Fake {
  static async available(options){requests.push(options);return Fake.availability;}
  static availability="available";
  get processLocally(){return this.local;} set processLocally(v){this.local=v;}
  constructor(){instances.push(this);}
  start(){assert.equal(this.processLocally,true);assert.equal(this.continuous,false);this.onaudiostart?.();}
  stop(){this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:"Fill Feedback with Hello"}}]});this.onend?.();}
  abort(){this.aborted=true;}
}
const create=(detect=()=>Fake,deadline=15000)=>new VoiceInput((state,notice)=>status.push({state,notice}),text=>captured.push(text),detect,deadline);
assert.equal(localRecognizer({SpeechRecognition:class{}}),undefined);
assert.equal(localRecognizer({SpeechRecognition:Fake}),Fake);
const v=create();
assert.equal(requests.length,0);
await v.start("en-IN");
assert.deepEqual(requests,[{langs:["en-IN"],processLocally:true}]);
assert.equal(captured.length,0);
v.stop();assert.deepEqual(captured,["Fill Feedback with Hello"]);assert.equal(status.at(-1).state,"idle");assert.equal(instances.at(-1).aborted,true);
Fake.availability="downloadable";await v.start("en-IN");assert.equal(instances.length,1);assert.match(status.at(-1).notice,/No cloud fallback/);
Fake.availability="available";await v.start("en-IN");const instance=instances.at(-1);const late=instance.onresult;v.cancel();late({resultIndex:0,results:[{isFinal:true,0:{transcript:"Submit"}}]});assert.equal(captured.length,1);assert.equal(instance.aborted,true);
await v.start("en-IN");instances.at(-1).onerror({error:"not-allowed"});assert.match(status.at(-1).notice,/denied/);assert.equal(captured.length,1);
const unavailable=create(()=>undefined);await unavailable.start("en-IN");assert.match(status.at(-1).notice,/not supported/);
const timed=create(()=>Fake,10);await timed.start("en-IN");await new Promise(r=>setTimeout(r,25));assert.equal(status.at(-1).state,"idle");assert.equal(captured.length,2);
const disposed=create();await disposed.start("en-IN");const closed=instances.at(-1);disposed.dispose();assert.equal(closed.aborted,true);assert.equal(closed.onresult,null);
console.log("8 local speech lifecycle scenarios passed (mock; only transcript callback, no actual microphone).");
let sessionCaptures=[], sessionStatus=[], sessionInstances=[], sessionChecks=[];
class FakeSession extends Fake {
  static async available(options){sessionChecks.push(options);return FakeSession.availability;}
  constructor(){super();sessionInstances.push(this);}
  start(){assert.equal(this.processLocally,true);assert.equal(this.continuous,true);this.onaudiostart?.();}
  say(text){this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:text}}]});}
  end(){this.onend?.();}
  stop(){this.end();}
}
const makeSession=(detect=()=>FakeSession,max=500,idle=200)=>new ListeningSession((state,notice,preview)=>sessionStatus.push({state,notice,preview}),text=>sessionCaptures.push(text),detect,max,idle,5);
const session=makeSession();
assert.equal(sessionInstances.length,0);
await session.start("en-IN");
assert.deepEqual(sessionChecks,[{langs:["en-IN"],processLocally:true}]);
sessionInstances[0].onresult({resultIndex:0,results:[{isFinal:false,0:{transcript:"Fill"}}]});
assert.equal(sessionStatus.at(-1).preview,"Fill");
assert.equal(sessionCaptures.length,0);
sessionInstances[0].say("Fill Feedback");
assert.equal(sessionStatus.at(-1).preview,"Fill Feedback");
assert.equal(sessionCaptures.length,0);
sessionInstances[0].onerror({error:"no-speech"});
sessionInstances[0].end();
await new Promise(r=>setTimeout(r,20));
assert.equal(sessionInstances.length,2,"explicit session re-arms after normal browser end");
assert.equal(sessionChecks.length,2);
sessionInstances[1].say("with Hello");
session.stop();
assert.deepEqual(sessionCaptures,["Fill Feedback with Hello"]);
await new Promise(r=>setTimeout(r,20));assert.equal(sessionInstances.length,2,"stop prevents re-arm");
await session.start("en-IN");const stale=sessionInstances.at(-1);const lateSessionEnd=stale.onend;
session.cancel();lateSessionEnd();await new Promise(r=>setTimeout(r,20));assert.equal(sessionInstances.at(-1),stale);assert.equal(stale.aborted,true);assert.equal(sessionCaptures.length,1);
await session.start("en-IN");const denied=sessionInstances.at(-1);denied.onerror({error:"not-allowed"});assert.equal(sessionStatus.at(-1).state,"idle");assert.equal(denied.aborted,true);
await session.start("en-IN");const closing=sessionInstances.at(-1);session.dispose();assert.equal(closing.onend,null);assert.equal(closing.aborted,true);
FakeSession.availability="downloadable";await session.start("en-IN");assert.match(sessionStatus.at(-1).notice,/No online fallback/);assert.equal(sessionInstances.at(-1),closing);
FakeSession.availability="available";const idleSession=makeSession(()=>FakeSession,500,10);
await idleSession.start("en-IN");await new Promise(r=>setTimeout(r,25));assert.equal(sessionStatus.at(-1).state,"idle");assert.match(sessionStatus.at(-1).notice,/without final speech/);
const maxSession=makeSession(()=>FakeSession,20,500);await maxSession.start("en-IN");sessionInstances.at(-1).say("Draft a response");await new Promise(r=>setTimeout(r,35));assert.equal(sessionStatus.at(-1).state,"idle");assert.match(sessionStatus.at(-1).notice,/15-minute limit/);assert.deepEqual(sessionCaptures,["Fill Feedback with Hello","Draft a response"]);
let delayedAvailability;class DelayedSession extends FakeSession { static available(){return new Promise(resolve=>{delayedAvailability=resolve;});} }
const delayed=makeSession(()=>DelayedSession);const waiting=delayed.start("en-IN");delayed.cancel();const count=sessionInstances.length;delayedAvailability("available");await waiting;assert.equal(sessionInstances.length,count,"cancelled asynchronous availability may not start microphone");
console.log("Explicit local listening sessions: normal re-arm, final transcript on stop, no callback before stop, cancel/stale/unmount, missing local pack, idle/max limits and pending-start cancellation passed.");

class DeferredMic extends FakeSession {start(){}}
const mic=makeSession(()=>DeferredMic);await mic.start("en-IN");assert.equal(sessionStatus.at(-1).state,"checking");
sessionInstances.at(-1).onaudiostart();assert.equal(sessionStatus.at(-1).state,"listening");mic.cancel();
console.log("Mic confirmation and live interim transcript tested without task execution.");

let handsfreeCommands=[], handsfreeTranscripts=[], handsfreeStatus=[];
const handsfree=new ListeningSession((state,notice,preview)=>handsfreeStatus.push({state,notice,preview}),t=>handsfreeTranscripts.push(t),()=>FakeSession,20,10,5,t=>handsfreeCommands.push(t),12);
await handsfree.start("en-IN",true);
const firstMic=sessionInstances.at(-1);
firstMic.say("Someone talking nearby");await new Promise(r=>setTimeout(r,20));assert.deepEqual(handsfreeCommands,[]);
firstMic.onresult({resultIndex:0,results:[{isFinal:false,0:{transcript:"Hush fill"}}]});await new Promise(r=>setTimeout(r,20));assert.deepEqual(handsfreeCommands,[]);
firstMic.say("Hush fill Feedback");firstMic.say("with Hello");await new Promise(r=>setTimeout(r,25));
assert.deepEqual(handsfreeCommands,["fill Feedback with Hello"]);assert.equal(handsfreeStatus.at(-1).state,"listening");assert.deepEqual(handsfreeTranscripts,[]);
firstMic.say("Hush fill Subject with Review");await new Promise(r=>setTimeout(r,25));
assert.deepEqual(handsfreeCommands,["fill Feedback with Hello","fill Subject with Review"]);assert.equal(firstMic.aborted,undefined,"mic stays on during dispatched tasks");
assert.equal(handsfree.suspendForSpeech(),true);assert(firstMic.aborted);assert.match(handsfreeStatus.at(-1).notice,/microphone paused/);
handsfree.resumeAfterSpeech();await new Promise(r=>setTimeout(r,15));const secondMic=sessionInstances.at(-1);assert.notEqual(secondMic,firstMic);assert.equal(handsfreeStatus.at(-1).state,"listening");
secondMic.say("Hush never dispatch after stop");handsfree.stop();await new Promise(r=>setTimeout(r,25));assert.equal(handsfreeCommands.length,2);assert.equal(handsfreeStatus.at(-1).state,"idle");assert.equal(secondMic.aborted,true);
console.log("Hands-free: explicit wake phrase, final-only debounce, continuous multiple dispatches, no idle limit, pause/resume for playback and stop fences passed.");

// Production debounce default: keep final-only wake guard, but no unnecessary one-second wait.
let rapidCommands=[];
const rapid=new ListeningSession(()=>{},()=>{},()=>FakeSession,5000,5000,5,t=>rapidCommands.push(t));
await rapid.start("en-IN",true);
const rapidMic=sessionInstances.at(-1);
rapidMic.say("Hush fill Feedback with prompt");
await new Promise(r=>setTimeout(r,100));
assert.deepEqual(rapidCommands,[]);
await new Promise(r=>setTimeout(r,330));
assert.deepEqual(rapidCommands,["fill Feedback with prompt"]);
rapid.stop();
console.log("PASS production command debounce: final-only wake-prefixed dispatch by ~430 ms.");
