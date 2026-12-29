import assert from "node:assert/strict";
import { build } from "esbuild";
const result = await build({ entryPoints: ["src/task/model.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const { inspectEngine, generateText } = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
globalThis.window = { setTimeout };
const descriptor = {type:"hello", version:1, mode:"shared", provider:"groq", model:"synthetic-model", local:false, requiresConsent:true, requiresPairing:true, ready:true};
const local = {type:"hello", version:1, mode:"local", provider:"smollm2", model:"HuggingFaceTB/SmolLM2-360M-Instruct", local:true, requiresConsent:false, requiresPairing:false, ready:true};
let actual = descriptor;
let responseText = "Synthetic response";
let payloads = [];
class FakeSocket {
  constructor(url) {
    assert.equal(url,"ws://127.0.0.1:9138");
    this.closed = false;
    setTimeout(()=>this.onopen?.(),0);
  }
  send(raw) {
    const payload = JSON.parse(raw);
    payloads.push(payload);
    if (payload.type === "hello") setTimeout(()=>this.onmessage?.({data:JSON.stringify(actual)}),0);
    else setTimeout(()=>this.onmessage?.({data:JSON.stringify({ok:true,text:responseText,model:actual.model,provider:actual.provider,mode:actual.mode,method:actual.mode==="local"?"local_model":"shared_provider",timingMs:1})}),0);
  }
  close() { this.closed=true; }
}
globalThis.WebSocket = FakeSocket;
const expected=await inspectEngine();
assert.equal(expected.provider,"groq");
assert.deepEqual(payloads,[{type:"hello",version:1}], "Inspection only sends a handshake");
payloads=[];
await assert.rejects(()=>generateText(expected,"draft_reply","Task","private source"),/Approve/);
assert.deepEqual(payloads,[]);
await assert.rejects(()=>generateText(expected,"draft_reply","Task","private source",{confirmed:true,includePageContext:false,pairingCode:"fixture-code"}),/Approve/);
await assert.rejects(()=>generateText(expected,"draft_reply","Task","",{confirmed:true,includePageContext:false,pairingCode:""}),/pairing code/);
assert.deepEqual(payloads,[]);
let response=await generateText(expected,"draft_reply","Synthetic task","",{confirmed:true,includePageContext:false,pairingCode:"fixture-code"});
assert.equal(response.method,"shared_provider");
assert.deepEqual(payloads[1],{type:"generate",version:1,mode:"draft_reply",instruction:"Synthetic task",context:"",consent:{confirmed:true,provider:"groq",model:"synthetic-model",includePageContext:false},pairingCode:"fixture-code"});
payloads=[];
response=await generateText(expected,"summary","Summarize","Exact approved page",{confirmed:true,includePageContext:true,pairingCode:"fixture-code"});
assert.equal(payloads[1].context,"Exact approved page");
assert.equal(payloads[1].consent.includePageContext,true);
payloads=[];
actual={...descriptor,model:"different-model"};
await assert.rejects(()=>generateText(expected,"draft_reply","Task","Source",{confirmed:true,includePageContext:true,pairingCode:"fixture-code"}),/destination changed/);
assert.deepEqual(payloads,[{type:"hello",version:1}]);
payloads=[];
actual=local;
const offline=await inspectEngine();
response=await generateText(offline,"draft_reply","Task","Local source");
assert.equal(response.method,"local_model");
assert.equal(payloads.at(-1).context,"Local source");
assert.equal(payloads.at(-1).consent,undefined);
console.log("Hush model transport: descriptor-only inspection, explicit scope, destination changes, and offline routing passed (mock WebSocket).");

responseText="a".repeat(1999)+"😀";
response=await generateText(offline,"draft_reply","Task","Local source");
assert.equal(response.text,responseText);
responseText+="b";
response=await generateText(offline,"draft_reply","Task","Local source");
assert.equal(response.text,"a".repeat(1999)+"😀");
console.log("Unicode response boundary regression passed.");

const instructionBoundary="a".repeat(1999)+"😀";
assert.equal((await generateText(offline,"draft_reply",instructionBoundary,"")).text,"a".repeat(1999)+"😀");
assert.equal(payloads.at(-1).instruction,instructionBoundary);
await assert.rejects(()=>generateText(offline,"draft_reply",instructionBoundary+"b",""),/reviewed text limits/);
console.log("Unicode request limit regression passed.");
