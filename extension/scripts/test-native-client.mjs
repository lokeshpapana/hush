import assert from "node:assert/strict";
import {build} from "esbuild";
const b=await build({entryPoints:["src/task/nativeApps.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {openNativeApp,validateAppApproval}=await import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));
const a={app:"calculator",pairingCode:"pairing-fixture-123",confirmed:true,localOnly:true};
const cap={type:"hello",version:1,ready:true,requiresConsent:true,requiresPairing:true,nativeApps:{apps:["calculator","notepad"],localOnly:true,requiresConsent:true,requiresPairing:true,maxLaunchesPerMinute:2}};
let descriptor=cap,receipt={ok:true,app:"calculator",status:"launch_requested",pid:1234},sent=[],hook;
class FakeSocket{constructor(url){assert.equal(url,"ws://127.0.0.1:9138");setTimeout(()=>this.onopen?.(),0);}
  send(raw){const d=JSON.parse(raw);sent.push(d);setTimeout(()=>{if(d.type==="hello")hook?.();this.onmessage?.({data:JSON.stringify(d.type==="hello"?descriptor:receipt)});},0);}
  close(){} }
globalThis.WebSocket=FakeSocket;
const scope=(c=new AbortController())=>({signal:c.signal,assertLive:()=>{if(c.signal.aborted)throw Error("revoked");}});
for(const bad of [{...a,app:"cmd"},{...a,confirmed:false},{...a,pairingCode:""}])assert.throws(()=>validateAppApproval(bad),/Approve/);
assert.equal(sent.length,0);
const r=await openNativeApp(a,scope());assert.equal(r.pid,1234);
assert.deepEqual(sent,[{type:"hello",version:1},{type:"open_app",version:1,app:"calculator",pairingCode:a.pairingCode,consent:{confirmed:true,app:"calculator",localOnly:true}}]);
sent=[];descriptor={...cap,nativeApps:undefined};
await assert.rejects(openNativeApp(a,scope()),/disabled|not enabled/);assert.deepEqual(sent,[{type:"hello",version:1}]);
sent=[];descriptor=cap;await assert.rejects(openNativeApp(a,{...scope(),assertBeforeSend:async()=>{throw Error("Page changed");}}),/Page changed/);assert.deepEqual(sent,[{type:"hello",version:1}]);
sent=[];const c=new AbortController();hook=()=>c.abort();
await assert.rejects(openNativeApp(a,scope(c)),/cancelled/);assert.deepEqual(sent,[{type:"hello",version:1}]);hook=undefined;
receipt={...receipt,app:"notepad"};await assert.rejects(openNativeApp(a,scope()),/No valid/);
console.log("PASS native-app client exact paired scope, unavailable and revoked refusal, matching PID launch receipt, no arbitrary paths or model fallback.");
