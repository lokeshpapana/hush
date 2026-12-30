import assert from "node:assert/strict";
import {build} from "esbuild";
import {webcrypto} from "node:crypto";
if(!globalThis.crypto)Object.defineProperty(globalThis,"crypto",{value:webcrypto});
const load=async name=>{const b=await build({entryPoints:[name],bundle:true,write:false,platform:"node",format:"esm"});return import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));};
const p=await load("src/panel/topbarProtocol.ts");
for(const url of ["https://127.0.0.1:8877/","http://127.0.0.1:8878/","http://localhost:8877/","https://example.com/","http://user:secret@127.0.0.1:8877/"])assert.equal(p.reviewUrl(url),false);
assert(p.reviewUrl("http://127.0.0.1:8877/form"));
for(const action of ["listen","start","apply","approve","paste","read","provider","submit"])assert.equal(p.allowedAction(action),false);
assert.deepEqual(p.cleanStatus({mic:"listening",task:"review",silent:true,privateTranscript:"never transmit"}),{mic:"off",task:"review",silent:true});
assert.equal(p.cleanStatus({mic:"live-ish",task:"idle",silent:false}),null);
assert(p.allowedFocus(6,99,6));assert(p.allowedFocus(6,99,99));assert(!p.allowedFocus(6,99,7));
assert(p.usableControlWindow({type:"popup",state:"normal"}));assert(!p.usableControlWindow({type:"popup",state:"minimized"}));
const t=await load("src/panel/target.ts");
const tab={id:3,windowId:6,url:"http://127.0.0.1:8877/form",active:true},grant={tabId:3,windowId:6,url:tab.url,documentId:"fixture-doc",token:"fixture-token",issuedAt:Date.now()};
let queryLog=[];
const queryApi={tabs:{query:async opts=>{queryLog.push(opts);return [tab];}}};
await t.queryAuthorizedActiveTab(queryApi);assert.deepEqual(queryLog.at(-1),{active:true,currentWindow:true});
t.enablePanelTarget();await assert.rejects(()=>t.queryAuthorizedActiveTab(queryApi),/activation ended/);
t.assignPanelTarget(grant);await t.queryAuthorizedActiveTab(queryApi);
assert.deepEqual(queryLog.at(-1),{active:true,windowId:6},"a separate control window must query the original target window");
let resolveQuery;const delayed=t.queryAuthorizedActiveTab({tabs:{query:()=>new Promise(r=>resolveQuery=r)}});
t.assignPanelTarget(null);t.assignPanelTarget({...grant,token:"replacement",documentId:"replacement-doc"});resolveQuery([tab]);await assert.rejects(()=>delayed,/activation ended/);
console.log("PASS fixture restriction, nonprivileged action allowlist, generic silent/status sanitization, target-window query and stale activation fence.");

const evt=()=>{const listeners=[];return {addListener:f=>listeners.push(f),fire:(...args)=>{for(const f of listeners)f(...args);}}};
let published=[],injected=[],created=[],closed=[],focused=[],focus=6,focusConfirmed=true,live={...tab},overlayOK=true,controlState="normal";
const runtime={id:"fixture-extension",getURL:path=>"chrome-extension://fixture-extension/"+path,onMessage:evt(),onConnect:evt(),sendMessage:async m=>{published.push(m);}};
globalThis.chrome={
 action:{onClicked:evt()},runtime,
 scripting:{executeScript:async options=>{injected.push(options);return [{frameId:0,documentId:"fixture-doc",result:options.func.name==="updateTopbar"?overlayOK:true}];}},
 tabs:{get:async()=>live,query:async()=>[{id:88,windowId:99}],onActivated:evt(),onUpdated:evt(),onRemoved:evt(),onDetached:evt()},
 windows:{get:async id=>({id,type:"popup",state:controlState}),getLastFocused:async()=>({id:focus,focused:focusConfirmed}),create:async opts=>{created.push(opts);focus=99;return {id:99,tabs:[{id:88,windowId:99}]};},
 remove:async win=>closed.push(win),update:async(win,opts)=>{focused.push([win,opts]);focus=win;return {id:win};},onRemoved:evt(),onFocusChanged:evt(),onBoundsChanged:evt()},
};
await load("src/background.topbar-review.ts");
const flush=()=>new Promise(r=>setTimeout(r,10));
const fire=(m,sender)=>{let response;runtime.onMessage.fire(m,sender,r=>response=r);return response;};
chrome.action.onClicked.fire({...tab,url:"https://example.com/"});await flush();assert.equal(created.length,0);assert.equal(injected.length,0);
chrome.action.onClicked.fire(tab);await flush();assert.equal(created.length,1);assert.equal(created[0].type,"popup");assert.match(created[0].url,/chrome-extension:\/\/fixture-extension\/src\/topbar.control\/index.html#/);
const token=created[0].url.split("#")[1];
assert(injected.some(x=>x.func.name==="mountTopbar"&&x.target.documentIds?.[0]==="fixture-doc"));
const controller={id:runtime.id,url:created[0].url,frameId:0,documentId:"control-doc",tab:{id:88,windowId:99}};
const overlay={id:runtime.id,url:tab.url,frameId:0,documentId:"fixture-doc",tab:{id:3,windowId:6}};
assert.equal(fire({type:"HUSH_TOPBAR_GET",token},overlay),undefined);
assert.equal(fire({type:"HUSH_TOPBAR_GET",token},{...controller,frameId:1}),undefined,"framed extension page cannot authorize");
assert.equal(fire({type:"HUSH_TOPBAR_GET",token},{...controller,tab:{id:88,windowId:6}}),undefined);
assert(fire({type:"HUSH_TOPBAR_GET",token},controller)?.grant);
assert.equal(fire({type:"HUSH_TOPBAR_CONSUME",token},controller).consumed,true);
assert.equal(fire({type:"HUSH_TOPBAR_CONSUME",token},controller).consumed,false);
const fakePort=sender=>({name:p.TOPBAR_PORT+token,sender,onDisconnect:evt(),onMessage:evt(),messages:[],disconnected:false,
 postMessage(m){this.messages.push(m);},disconnect(){this.disconnected=true;this.onDisconnect.fire();}});
const badPort=fakePort(overlay);runtime.onConnect.fire(badPort);assert(badPort.disconnected);
const port=fakePort(controller);runtime.onConnect.fire(port);assert.equal(port.messages[0].type,"HUSH_TOPBAR_CONNECTED");
port.onMessage.fire({type:"HUSH_TOPBAR_STATUS",status:{mic:"listening",task:"idle",silent:false,transcript:"do not reveal"}});
await flush();const statusCall=injected.filter(x=>x.func.name==="updateTopbar").at(-1);
assert.deepEqual(statusCall.args[1],{mic:"listening",task:"idle",silent:false});assert.equal(statusCall.target.documentIds[0],"fixture-doc");
assert.equal(fire({type:"HUSH_TOPBAR_SAFE_ACTION",token,action:"start"},overlay),undefined);
assert.equal(fire({type:"HUSH_TOPBAR_SAFE_ACTION",token,action:"apply"},overlay),undefined);
assert.equal(fire({type:"HUSH_TOPBAR_SAFE_ACTION",token,action:"stop"},{...overlay,documentId:"wrong"}),undefined);
assert.equal(fire({type:"HUSH_TOPBAR_SAFE_ACTION",token,action:"stop"},overlay).ok,true);assert.equal(published.at(-1).action,"stop");
assert.equal(fire({type:"HUSH_TOPBAR_SAFE_ACTION",token,action:"silent"},overlay).ok,true);assert.equal(published.at(-1).action,"silent");
assert.equal(fire({type:"HUSH_TOPBAR_SAFE_ACTION",token,action:"settings"},overlay).ok,true);assert.deepEqual(focused.at(-1),[99,{focused:true}]);
chrome.windows.onFocusChanged.fire(6);assert.equal(closed.length,0,"webpage focus must not stop visible control");
chrome.windows.onFocusChanged.fire(99);assert.equal(closed.length,0);
// Observed Windows failure: transient WINDOW_ID_NONE on control -> target transfer.
focus=6;focusConfirmed=true;chrome.windows.onFocusChanged.fire(-1);
assert.equal(closed.length,0,"NONE must not synchronously close owned windows");
chrome.windows.onFocusChanged.fire(6);await new Promise(r=>setTimeout(r,310));
assert.equal(closed.length,0,"explicit allowed target focus cancels the grace timer");
chrome.windows.onFocusChanged.fire(-1);await new Promise(r=>setTimeout(r,310));
assert.equal(closed.length,0,"same focused target confirmed by getLastFocused preserves session");

port.onMessage.fire({type:"HUSH_TOPBAR_HEARTBEAT"});await flush();assert.equal(injected.filter(x=>x.func.name==="updateTopbar").length>=2,true);
chrome.tabs.onActivated.fire({windowId:6,tabId:4});await flush();assert(closed.includes(99));assert(port.disconnected);
assert(injected.some(x=>x.func.name==="removeTopbar"&&x.args[0]===token));assert.equal(fire({type:"HUSH_TOPBAR_GET",token},controller),undefined);
// Reopening uses a fresh toolbar grant; minimizing or losing the trusted control port ends it.
async function reopen(){
  focus=6;controlState="normal";chrome.action.onClicked.fire(tab);await flush();
  const url=created.at(-1).url,fresh=url.split("#")[1],sender={...controller,url,documentId:"control-"+fresh};
  assert(fire({type:"HUSH_TOPBAR_GET",token:fresh},sender)?.grant);
  assert.equal(fire({type:"HUSH_TOPBAR_CONSUME",token:fresh},sender).consumed,true);
  const next=fakePort(sender);next.name=p.TOPBAR_PORT+fresh;runtime.onConnect.fire(next);assert.equal(next.messages[0].type,"HUSH_TOPBAR_CONNECTED");
  return {fresh,next};
}
let reopened=await reopen();focus=6;focusConfirmed=true;
reopened.next.onMessage.fire({type:"HUSH_TOPBAR_PAUSE_HIDDEN"});await flush();
let pausedCall=injected.filter(x=>x.func.name==="updateTopbar").at(-1);
assert.deepEqual(pausedCall.args[1],{mic:"off",task:"idle",silent:false,paused:true});
assert.equal(reopened.next.disconnected,false,"occlusion retains only passive paused bar and port");
reopened.next.onMessage.fire({type:"HUSH_TOPBAR_STATUS",status:{mic:"listening",task:"working",silent:false}});await flush();
assert.deepEqual(injected.filter(x=>x.func.name==="updateTopbar").at(-1).args[1],{mic:"off",task:"idle",silent:false,paused:true},"late listening status cannot revive hidden mic indicator");
assert.equal(fire({type:"HUSH_TOPBAR_GET",token:reopened.fresh},{...controller,url:created.at(-1).url,documentId:"control-"+reopened.fresh}).grant,null,"paused token cannot grant tasks again");
assert.equal(fire({type:"HUSH_TOPBAR_SAFE_ACTION",token:reopened.fresh,action:"focus"},overlay).ok,true,"paused overlay can only focus trusted inactive controls");
chrome.windows.onFocusChanged.fire(6);assert.equal(reopened.next.disconnected,false);
controlState="minimized";chrome.windows.onBoundsChanged.fire({id:99,state:"minimized"});await flush();assert(reopened.next.disconnected,"explicit minimization revokes immediately");
reopened=await reopen();controlState="minimized";reopened.next.onMessage.fire({type:"HUSH_TOPBAR_HEARTBEAT"});await flush();
assert(reopened.next.disconnected);assert(injected.some(x=>x.func.name==="removeTopbar"&&x.args[0]===reopened.fresh));
reopened=await reopen();reopened.next.disconnect();await flush();
assert(injected.some(x=>x.func.name==="removeTopbar"&&x.args[0]===reopened.fresh));
reopened=await reopen();overlayOK=false;reopened.next.onMessage.fire({type:"HUSH_TOPBAR_STATUS",status:{mic:"listening",task:"idle",silent:false}});await flush();
assert(reopened.next.disconnected);overlayOK=true;
reopened=await reopen();chrome.windows.onFocusChanged.fire(777);assert(reopened.next.disconnected,"explicit unrelated window must revoke immediately");
reopened=await reopen();focusConfirmed=false;chrome.windows.onFocusChanged.fire(-1);
assert.equal(reopened.next.disconnected,false);await new Promise(r=>setTimeout(r,310));assert(reopened.next.disconnected,"actual lost focus revokes after bounded grace");focusConfirmed=true;

console.log("PASS exact toolbar document proof, separate top-level extension window, one-use grant, sender/frame/document fencing, port heartbeat, safe overlay-only cancellation, target/control focus, navigation/minimize/disconnect/overlay-removal revocation.");

// Source-exact isolated overlay rendering with a minimal DOM fixture. This is not a browser/mic test.
const o=await load("src/panel/topbarOverlay.ts");
class El{
  constructor(tag){this.tagName=tag;this.children=[];this.attrs={};this.style={cssText:""};this.isConnected=true;this.handlers={};this.className="";this.textContent="";}
  append(...nodes){this.children.push(...nodes);}
  attachShadow(){this.shadow=new El("shadow");return this.shadow;}
  setAttribute(k,v){this.attrs[k]=v;} addEventListener(k,f){this.handlers[k]=f;}
  remove(){this.isConnected=false;}
}
globalThis.document={createElement:t=>new El(t),documentElement:new El("html"),visibilityState:"visible",addEventListener(){},removeEventListener(){}};
globalThis.window={addEventListener(){},removeEventListener(){}};
globalThis.MutationObserver=class{constructor(f){this.f=f;}observe(){}disconnect(){}};
published=[];o.mountTopbar("synthetic");
const host=document.documentElement.children[0],bar=host.shadow.children[1];
assert.match(host.style.cssText,/width:min\(356px,calc\(100vw - 16px\)\)/);assert.match(host.style.cssText,/height:34px/);
assert.equal(bar.children[2].textContent,"Mic off");assert.equal(bar.children[3].textContent,"Listen");
const click=(button,isTrusted)=>button.handlers.click({isTrusted,stopPropagation(){},preventDefault(){}});
click(bar.children[3],false);assert.equal(published.length,0,"synthetic click cannot request even safe focus");
click(bar.children[3],true);assert.equal(published.at(-1).action,"focus");
assert.equal(o.updateTopbar("synthetic",{mic:"listening",task:"review",silent:false},2),true);
assert.equal(bar.children[2].textContent,"Listening · Review");assert.equal(bar.children[3].textContent,"Stop");
o.updateTopbar("synthetic",{mic:"off",task:"idle",silent:false},3);
o.updateTopbar("synthetic",{mic:"listening",task:"working",silent:false},2);
assert.equal(bar.children[2].textContent,"Mic off","stale async status update cannot re-show listening");
o.updateTopbar("synthetic",{mic:"off",task:"idle",silent:false,paused:true},4);assert.equal(bar.children[2].textContent,"Paused · mic off");assert.equal(bar.children[3].textContent,"Open");
o.removeTopbar("synthetic");assert.equal(host.isConnected,false);
console.log("PASS closed-shadow visual state, no synthetic action, truthful mic indicator, monotonic status, 356×34 geometry and cleanup (DOM mock).");

let losses=0,finishFocus;
const settler=new p.TopbarFocusSettler(id=>id===6||id===99,()=>new Promise(r=>finishFocus=r),()=>losses++,10);
settler.changed(-1);await new Promise(r=>setTimeout(r,20));settler.changed(6);finishFocus({id:88,focused:true});await new Promise(r=>setTimeout(r,10));assert.equal(losses,0,"stale async focus result from earlier transition is fenced");
settler.changed(88);assert.equal(losses,1);settler.cancel();
const never=new p.TopbarFocusSettler(id=>id===6,()=>new Promise(()=>{}),()=>losses++,10);
never.changed(-1);await new Promise(r=>setTimeout(r,100));assert.equal(losses,2,"unanswered focus verification fails closed within deadline");
const repeated=new p.TopbarFocusSettler(id=>id===6,async()=>({id:6,focused:false}),()=>losses++,30);
repeated.changed(-1);await new Promise(r=>setTimeout(r,18));repeated.changed(-1);await new Promise(r=>setTimeout(r,20));assert.equal(losses,3,"repeated NONE must not extend original timeout");
console.log("PASS bounded focus settling, repeated NONE coalescing, exact revalidation, stale transition fencing and timeout.");
