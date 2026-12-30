// Source-exact browser/worker API mocks. No physical microphone or web permissions.
import assert from "node:assert/strict";
import {build} from "esbuild";
import {webcrypto} from "node:crypto";
if(!globalThis.crypto)Object.defineProperty(globalThis,"crypto",{value:webcrypto});
const load=async name=>{
  const b=await build({entryPoints:[name],bundle:true,write:false,platform:"node",format:"esm"});
  return import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));
};
const t=await load("src/panel/target.ts");
const tab={id:3,windowId:6,url:"https://fixture.invalid/form",active:true};
const grant={tabId:3,windowId:6,url:tab.url,documentId:"doc-A",token:"fixture-token-1",issuedAt:Date.now()};
assert(t.validActivation(grant));assert(t.grantMatches(grant,tab));
// Clicking inside the current webpage while the panel is visible leaves the owning browser window unchanged.
assert.equal(t.leavesOwningWindow(6,6),false);
assert.equal(t.leavesOwningWindow(6,7),true);
assert.equal(t.leavesOwningWindow(6,-1),true);
for(const url of ["chrome://settings","chrome-extension://test/index.html","file:///tmp/a","https://chromewebstore.google.com/detail/x","https://fixture.invalid/checkout","https://fixture.invalid/%6cogin","https://user:secret@fixture.invalid/"]){
  assert.equal(t.ordinaryPanelUrl(url),false,url);
}
for(const changed of [{...tab,id:4},{...tab,windowId:9},{...tab,url:tab.url+"#section"},{...tab,url:undefined},{...tab,active:false}]){
  assert.equal(t.grantMatches(grant,changed),false);
}
assert.equal(t.validActivation({...grant,issuedAt:Date.now()-11_000}),false);
let calls=[];const api={tabs:{sendMessage:(id,msg,opts)=>{calls.push(["send",id,msg,opts]);return Promise.resolve({});}},scripting:{executeScript:async options=>{calls.push(["inject",options]);}}};
await t.scopedSendMessage(api,3,{type:"fixture"});assert.equal(calls.at(-1)[3],undefined);
t.enablePanelTarget();
assert.throws(()=>t.guardPanelTab(tab));assert.throws(()=>t.scopedSendMessage(api,3,{}));
t.assignPanelTarget(grant);t.guardPanelTab(tab);
const taskVersion=t.capturePanelVersion();t.guardPanelVersion(taskVersion);
await t.scopedSendMessage(api,3,{type:"fixture"});assert.deepEqual(calls.at(-1)[3],{documentId:"doc-A"});
await t.scopedExecuteScript(api,3,["src/content-script.js"]);assert.deepEqual(calls.at(-1)[1].target,{tabId:3,documentIds:["doc-A"]});
assert.throws(()=>t.scopedSendMessage(api,4,{}));
t.assignPanelTarget(null);assert.throws(()=>t.scopedExecuteScript(api,3,[]));assert.throws(()=>t.guardPanelVersion(taskVersion));
t.assignPanelTarget({...grant,token:"new-fixture-token",documentId:"doc-B"});
assert.throws(()=>t.guardPanelVersion(taskVersion),"old task cannot rebind to same tab after activation changes");
t.guardPanelVersion(t.capturePanelVersion());
console.log("PASS exact toolbar tab/window/URL/document scoping, restricted URLs, fragment and activation expiry, no scope change in ordinary popup builds.");

const evt=()=>{let fn;return {addListener:f=>fn=f,fire:(...args)=>fn?.(...args)}};
let published=[],opened=[],injected=[],doc="doc-A",live={...tab};
globalThis.chrome={
 action:{onClicked:evt()},sidePanel:{open:opts=>{opened.push(opts);return Promise.resolve();}},
 runtime:{id:"fixture-extension",getURL:path=>"chrome-extension://fixture-extension/"+path,onMessage:evt(),sendMessage:async m=>published.push(m)},
 scripting:{executeScript:async options=>{injected.push(options);return [{frameId:0,documentId:doc}]}},
 tabs:{get:async()=>live,onActivated:evt(),onUpdated:evt(),onRemoved:evt(),onDetached:evt()},
 windows:{onRemoved:evt(),onFocusChanged:evt()},
};
await load("src/background.store-next.ts");
const sender={id:chrome.runtime.id,url:chrome.runtime.getURL(t.PANEL_PATH)};
const flush=()=>new Promise(r=>setTimeout(r,5));
const get=()=>{let got;chrome.runtime.onMessage.fire({type:"HUSH_PANEL_GET_ACTIVATION",windowId:6},sender,r=>got=r);return got?.grant;};
const consume=token=>{let got;chrome.runtime.onMessage.fire({type:"HUSH_PANEL_CONSUME_ACTIVATION",windowId:6,token},sender,r=>got=r);return got?.consumed;};
chrome.action.onClicked.fire(tab);assert.deepEqual(opened,[{windowId:6}],"side panel opens in toolbar user gesture before async checks");
await flush();let fresh=get();assert(fresh);assert.equal(fresh.documentId,"doc-A");assert.equal(injected.length,1);
assert.equal(published.at(-1).type,"HUSH_PANEL_ACTIVATION");
let leaked;chrome.runtime.onMessage.fire({type:"HUSH_PANEL_GET_ACTIVATION",windowId:6},{id:chrome.runtime.id,url:"https://fixture.invalid/"},r=>leaked=r);assert.equal(leaked,undefined);
chrome.tabs.onUpdated.fire(42,{status:"loading"},{...tab,id:42});assert(get(),"unrelated background tab must not invalidate activation");
chrome.windows.onFocusChanged.fire(6);assert(get(),"focus between visible panel and page in the same browser window preserves activation");
assert.equal(consume("wrong-token"),false);assert.equal(consume(fresh.token),true);assert.equal(consume(fresh.token),false);assert.equal(get(),null);
chrome.action.onClicked.fire(tab);await flush();fresh=get();assert(fresh);
chrome.tabs.onUpdated.fire(3,{status:"loading"},tab);assert.equal(get(),null,"same-URL reload invalidates pending activation");
chrome.action.onClicked.fire(tab);await flush();const delayed=get();assert(delayed);
chrome.tabs.onActivated.fire({windowId:6,tabId:4});chrome.tabs.onActivated.fire({windowId:6,tabId:3});
assert.equal(get(),null);assert.equal(consume(delayed.token),false,"delayed GET cannot restore revoked grant after away/back");
chrome.action.onClicked.fire(tab);await flush();assert(get());
chrome.windows.onFocusChanged.fire(-1);assert.equal(get(),null,"leaving the owning browser window revokes activation");
chrome.action.onClicked.fire({...tab,url:"chrome://settings"});await flush();assert.equal(get(),null);
doc=undefined;chrome.action.onClicked.fire(tab);await flush();assert.equal(get(),null,"no authorized document proof means no activation");
console.log("PASS background toolbar gesture, exact top document proof, one-time sender-scoped activation, unrelated tab stability, reload/switch/restricted/no-proof refusal.");
