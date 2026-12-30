import assert from "node:assert/strict";
import {build} from "esbuild";
const b=await build({stdin:{contents:"export * from './src/task/voice'; export {planTask} from './src/task/planner';",resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"node",format:"esm"});
const {ListeningSession,VoiceInput,localRecognizer,groqRecognizer,planTask}=await import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let checks=[],instances=[],status=[],commands=[],locals=0;
class MockGroq {
  static route="groq-whisper"; static availability="available";
  static async available(opts){checks.push(opts);return this.availability;}
  route="groq-whisper"; processLocally=false;
  constructor(){instances.push(this);}
  start(){assert.equal(this.processLocally,false);assert.equal(this.continuous,true);this.started=true;this.onaudiostart?.();}
  abort(){this.aborted=true;}
  say(text){this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:text}}]});}
}
const approve={route:"groq-whisper",confirmed:true};
let ctor=MockGroq;
const create=(max=1000,idle=500)=>new ListeningSession((state,notice)=>status.push({state,notice}),()=>assert.fail("No remote one-shot transcript"),()=>{locals++;return undefined;},max,idle,5,t=>commands.push(t),5,()=>ctor);
assert.equal(groqRecognizer({}),undefined);
assert.equal(groqRecognizer({__HUSH_GROQ_SPEECH__:class{}}),undefined);
assert.equal(groqRecognizer({__HUSH_GROQ_SPEECH__:MockGroq}),MockGroq);
assert.equal(localRecognizer({SpeechRecognition:MockGroq}),undefined);
const noApproval=create();
await noApproval.start("en-IN",true);
assert.equal(locals,1); assert.equal(checks.length,0);assert.equal(instances.length,0);
await noApproval.start("en-IN",true,{route:"groq-whisper",confirmed:false});
assert.equal(checks.length,0); assert.match(status.at(-1).notice,/requires explicit/);
await noApproval.start("en-IN",false,approve);
assert.equal(instances.length,0);assert.match(status.at(-1).notice,/hands-free/);
const one=new VoiceInput((state,notice)=>status.push({state,notice}),()=>assert.fail(),()=>MockGroq);
await one.start("en-IN");assert.equal(instances.length,0);
const live=create();
await live.start("en-IN",true,approve);
assert.deepEqual(checks,[{langs:["en-IN"]}]);
assert.equal(instances[0].started,true);assert.match(status.at(-1).notice,/Groq Whisper/);
assert.equal(locals,1);
instances[0].say("talking nearby");await wait(15);assert.deepEqual(commands,[]);
instances[0].say("Hush open settings");await wait(15);assert.deepEqual(commands,["open settings"]);
instances[0].say("Hush. Fill subject with review notes.");await wait(15);
instances[0].say("Hey Hush: draft a reply");await wait(15);
instances[0].say("Hey, Hush! open settings");await wait(15);
assert.deepEqual(commands,["open settings","Fill subject with review notes.","draft a reply","open settings"]);
instances[0].say("Hush, fill, Subject with Review Notes.");await wait(15);
assert.deepEqual(planTask(commands.at(-1)),{kind:"fill",assignments:[{label:"Subject",value:"Review Notes."}]});
instances[0].say("Hush, fill, Feedback with nice design, more detail.");await wait(15);
assert.deepEqual(planTask(commands.at(-1)),{kind:"fill",assignments:[{label:"Feedback",value:"nice design, more detail."}]});
instances[0].say("Hey Hush! set: Subject with Keep: A, B.");await wait(15);
assert.deepEqual(planTask(commands.at(-1)),{kind:"fill",assignments:[{label:"Subject",value:"Keep: A, B."}]});
instances[0].say("Hush, filler, Subject with changed.");await wait(15);
assert.equal(commands.at(-1),"filler, Subject with changed.");
assert.equal(planTask(commands.at(-1)).kind,"unknown");
for(const nearby of ["Huush. open settings","Hushes! open settings","I said Hush. open settings","hey another voice Hush open settings","Hush.","Hush...","Hey Hush !!"]){instances[0].say(nearby);await wait(15);}
assert.equal(commands.length,8,"No fuzzy wake or embedded mention accepted");
const late=instances[0].onresult;
live.stop();assert.equal(instances[0].aborted,true);late({resultIndex:0,results:[{isFinal:true,0:{transcript:"Hush never run"}}]});await wait(15);assert.equal(commands.length,8);
await live.start("en-IN",true,approve);const second=instances.at(-1);
second.onerror({error:"not-allowed"});assert.equal(second.aborted,true);assert.match(status.at(-1).notice,/No fallback/);assert.equal(locals,1);
await live.start("en-IN",true,approve);const ended=instances.at(-1);ended.onend();await wait(15);assert.equal(instances.at(-1),ended);assert.match(status.at(-1).notice,/new approved session/);
await live.start("en-IN",true,approve);const speaking=instances.at(-1);assert.equal(live.suspendForSpeech(),true);assert.equal(speaking.aborted,true);ctor=class extends MockGroq{};live.resumeAfterSpeech();await wait(15);assert.equal(instances.at(-1),speaking);assert.match(status.at(-1).notice,/changed/);ctor=MockGroq;
MockGroq.availability="unavailable";await live.start("en-IN",true,approve);assert.equal(instances.at(-1),speaking);assert.equal(locals,1);MockGroq.availability="available";
const short=create(20,1000);await short.start("en-IN",true,approve);const timed=instances.at(-1);await wait(45);assert.equal(timed.aborted,true);assert.match(status.at(-1).notice,/15-minute limit/);
const idle=create(1000,20);await idle.start("en-IN",true,approve);const quiet=instances.at(-1);await wait(45);assert.equal(quiet.aborted,true);assert.match(status.at(-1).notice,/without final speech/);
let release;ctor=class extends MockGroq{static available(){return new Promise(r=>{release=r;});}};
const delayed=create();const pending=delayed.start("en-IN",true,approve);delayed.cancel("Silent mode: microphone off.");release("available");await pending;assert.equal(instances.at(-1),quiet);
ctor=MockGroq;
const mislabeled=class extends MockGroq {processLocally=true;};ctor=mislabeled;await live.start("en-IN",true,approve);assert.equal(instances.at(-1).started,undefined);assert.equal(instances.at(-1).aborted,true);
assert.equal(locals,1);
console.log("Groq speech mocked: default local, route/approval guard, hands-free only, external marker false, wake phrase, stop/error/changed/unavailable/expiry, stale callback and pending Silent cancellation.");
