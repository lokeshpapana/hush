import assert from "node:assert/strict";
import { build } from "esbuild";
const result = await build({ entryPoints: ["src/task/model.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const { inspectEngine, generateText, resolveProviderRoutes } = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
globalThis.window = { setTimeout };
const descriptor = {type:"hello", version:1, mode:"shared", provider:"groq", model:"synthetic-model", local:false, requiresConsent:true, requiresPairing:true, ready:true};
const local = {type:"hello", version:1, mode:"local", provider:"smollm2", model:"HuggingFaceTB/SmolLM2-360M-Instruct", local:true, requiresConsent:false, requiresPairing:false, ready:true};
let actual = descriptor;
let responseText = "Synthetic response";
let routeResponse;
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
    else setTimeout(()=>this.onmessage?.({data:JSON.stringify(routeResponse || {ok:true,text:responseText,model:actual.model,provider:actual.provider,mode:actual.mode,method:actual.mode==="local"?"local_model":"shared_provider",timingMs:1})}),0);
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
const contextBoundary="a".repeat(5999)+"😀";
await generateText(offline,"draft_reply","Task",contextBoundary);
assert.equal(payloads.at(-1).context,contextBoundary);
await assert.rejects(()=>generateText(offline,"draft_reply","Task",contextBoundary+"b"),/reviewed text limits/);
console.log("Unicode request and source-context limit regressions passed.");

const nvidia = {provider:"nvidia",model:"nvidia/nemotron-3.5-super-vl-120b-a12b"};
const groq = {provider:"groq",model:"openai/gpt-oss-20b"};
const cf = {provider:"cloudflare",model:"@cf/meta/llama-3.1-8b-instruct"};
actual={...descriptor,...nvidia,routes:[nvidia,groq,cf],freeOnly:true};
const group=await inspectEngine();
payloads=[];
await assert.rejects(()=>generateText(group,"answer","Simple draft","",{confirmed:true,includePageContext:false,pairingCode:"fixture-code"}),/full ordered/);
assert.deepEqual(payloads,[]);
routeResponse={ok:true,text:"Draft from approved route",...cf,attemptedProviders:[groq,cf],mode:"shared",method:"shared_provider",timingMs:1};
const approved={confirmed:true,includePageContext:false,pairingCode:"fixture-code",routeReviewed:true};
response=await generateText(group,"answer","Simple draft","",approved);
assert.deepEqual(payloads.at(-1).consent.routes,[groq,cf,nvidia]);
assert.equal(payloads.at(-1).consent.instruction,"Simple draft");
assert.equal(payloads.at(-1).consent.context,"");
assert.equal(response.engine.provider,"cloudflare");
assert.deepEqual(response.attemptedProviders,[groq,cf]);
routeResponse={...routeResponse,...nvidia,attemptedProviders:[nvidia]};
response=await generateText(group,"answer","Research a topic","",approved);
assert.deepEqual(payloads.at(-1).consent.routes,[nvidia,groq,cf]);
routeResponse={...routeResponse,...cf,attemptedProviders:[cf]};
await assert.rejects(()=>generateText(group,"answer","Research a topic","",approved),/matching result/);
actual={...actual,routes:[nvidia,cf,groq]};
await assert.rejects(()=>generateText(group,"answer","Simple draft","",approved),/destination changed/);
console.log("Provider group transport: full exact scope, adaptive order, approved fallback provenance, mismatched receipt and changed route refused.");

const lightning={provider:"nvidia",model:"nvidia/nemotron-3.5-lightning-30b-a3b"};
assert.deepEqual(resolveProviderRoutes([lightning,groq,cf],"Simple draft"),[groq,lightning,cf]);
assert.deepEqual(resolveProviderRoutes([lightning,groq,cf],"Investigate topic"),[groq,cf,lightning]);
console.log("NVIDIA Lightning routine ranking and complex fallback order verified.");

// Shared multilingual vectors executed by the Python sidecar suite as well.
const {readFileSync}=await import("node:fs");
const routeVectors=JSON.parse(readFileSync(new URL("../../test-fixtures/provider-route-unicode.json",import.meta.url),"utf8"));
for(const {instruction,first} of routeVectors)assert.equal(resolveProviderRoutes([nvidia,groq,cf],instruction)[0].provider,first,instruction);
console.log("PASS shared Unicode route classification vectors.");

// Cancellation after initial engine handshake must prevent any old page data transmission.
actual=local;routeResponse=undefined;const lifetimeExpected=await inspectEngine();payloads=[];
const controller=new AbortController();let checks=0;
await assert.rejects(()=>generateText(lifetimeExpected,"answer","Fixture task","old page text",undefined,
 {assertLive(){if(++checks>1)throw Error("Task cancelled");},signal:controller.signal}),/cancelled/);
assert.deepEqual(payloads,[{type:"hello",version:1}]);
console.log("PASS revoked operation after descriptor handshake cannot transmit task or old page data.");
