// Actual chat-only module and model transport with a mocked loopback engine. No DOM/browser/voice APIs.
import assert from "node:assert/strict";
import { build } from "esbuild";
const built=await build({entryPoints:["src/task/chat.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {prepareChat,sendChat}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
for(const name of ["chrome","browser","document","SpeechRecognition","webkitSpeechRecognition","navigator"]){
 if(!Object.getOwnPropertyDescriptor(globalThis,name)?.configurable && Object.hasOwn(globalThis,name))continue;
 Object.defineProperty(globalThis,name,{configurable:true,get(){throw Error("Chat must not touch "+name);}});
}
globalThis.window={setTimeout};
const shared={type:"hello",version:1,mode:"shared",provider:"groq",model:"fixture",local:false,requiresConsent:true,requiresPairing:true,ready:true};
const local={...shared,mode:"local",provider:"smollm2",local:true,requiresConsent:false,requiresPairing:false};
let engine=shared,requests=[],offline=false;
class Socket{
 constructor(url){assert.equal(url,"ws://127.0.0.1:9138");setTimeout(()=>offline?this.onerror?.():this.onopen?.(),0);}
 send(raw){const message=JSON.parse(raw);requests.push(message);setTimeout(()=>this.onmessage?.({data:JSON.stringify(message.type==="hello"?engine:{ok:true,text:"Chat text only.",model:engine.model,provider:engine.provider,mode:engine.mode,method:engine.mode==="shared"?"shared_provider":"local_model",timingMs:1})}),0);}
 close(){}
}
globalThis.WebSocket=Socket;
const turn=await prepareChat("Fill Feedback with Hello");
assert.deepEqual(requests,[{type:"hello",version:1}],"descriptor only; no chat text before consent");
await assert.rejects(()=>sendChat(turn),/Approve/);assert.equal(requests.length,1);
const result=await sendChat(turn,"fixture-pairing");
assert.equal(result.text,"Chat text only.");
assert.deepEqual(requests.at(-1),{type:"generate",version:1,mode:"chat",instruction:"Fill Feedback with Hello",context:"",consent:{confirmed:true,provider:"groq",model:"fixture",includePageContext:false},pairingCode:"fixture-pairing"});
await assert.rejects(async()=>sendChat(await prepareChat("Submit this form")),/Approve/);
engine=local;
const localTurn=await prepareChat("Open the page");
assert.equal((await sendChat(localTurn)).text,"Chat text only.");
assert.deepEqual(requests.at(-1),{type:"generate",version:1,mode:"chat",instruction:"Open the page",context:""});
offline=true;
await assert.rejects(()=>prepareChat("Hello"),/offline/i);
await assert.rejects(()=>prepareChat(" "),/characters/);
console.log("Silent chat: descriptor only, per-message consent, action-like text remains chat, no page/voice API, local route, missing engine and empty input passed (mock).");
