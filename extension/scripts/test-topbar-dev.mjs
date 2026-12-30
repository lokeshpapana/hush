import assert from "node:assert/strict";
import {build} from "esbuild";
import {webcrypto} from "node:crypto";
if(!globalThis.crypto)Object.defineProperty(globalThis,"crypto",{value:webcrypto});
const load=async(name,dev=true)=>{const b=await build({entryPoints:[name],bundle:true,write:false,platform:"node",format:"esm",define:{__HUSH_TOPBAR_DEV__:String(dev)}});return import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));};
const protocol=await load("src/panel/topbarProtocol.ts"), review=await load("src/panel/topbarProtocol.ts",false);
assert(protocol.topbarUrl("https://fixture.invalid/help"));assert(!review.topbarUrl("https://fixture.invalid/help"));
assert(review.topbarUrl("http://127.0.0.1:8877/"));
for(const url of ["https://chromewebstore.google.com/x","https://fixture.invalid/signin","https://fixture.invalid/%6cogin","chrome://settings","file:///tmp/x","https://user:secret@fixture.invalid/"])assert(!protocol.topbarUrl(url));
const proof=await load("src/panel/topbarPageProof.ts");
let valueReads=0;
class FakeDoc{
 constructor(nodes=[]){this.nodes=nodes;this.visibilityState="visible";for(const n of nodes)n.root=this;}
 querySelectorAll(q){if(q==="*")return this.nodes;return this.nodes.filter(n=>["INPUT","TEXTAREA","SELECT","IFRAME","FRAME"].includes(n.tagName)||n.attrs.contenteditable==="true"||["textbox","spinbutton"].includes(n.attrs.role));}
 getElementById(id){return this.nodes.find(x=>x.attrs.id===id)||null;}
 createTreeWalker(label){let i=0;return{nextNode:()=>label.textNodes?.[i++]||null};}
}
class FakeShadow extends FakeDoc{constructor(nodes,host){super(nodes);this.host=host;}}
class El{
 constructor(tag,attrs={},style={}){this.tagName=tag.toUpperCase();this.attrs=attrs;this.style={display:"block",visibility:"visible",opacity:"1",contentVisibility:"visible",...style};this.isConnected=true;this.parentElement=null;this.root=null;this.shadowRoot=null;this.labels=null;}
 getAttribute(k){if(k==="value"){valueReads++;throw Error("Forbidden value read");}return this.attrs[k]??null;}
 get value(){valueReads++;throw Error("Forbidden .value read");}
 getClientRects(){return this.style.display==="none"?[]:[{width:this.rectWidth??100,height:20}];}
 getRootNode(){return this.root;}
 matches(q){return q===":defined"&&this.defined===true;}
 closest(q){let n=this;while(n){if(["INPUT","TEXTAREA","SELECT","OPTION"].includes(n.tagName)||n.attrs.contenteditable==="true")return n;n=n.parentElement;}return null;}
}
globalThis.Document=FakeDoc;globalThis.ShadowRoot=FakeShadow;globalThis.Element=El;globalThis.NodeFilter={SHOW_TEXT:4};
globalThis.window={};window.top=window;globalThis.location={href:"https://fixture.invalid/help"};globalThis.getComputedStyle=e=>e.style;
const inspect=nodes=>{globalThis.document=new FakeDoc(nodes);return proof.inspectTopbarPage(location.href);};
assert.deepEqual(inspect([new El("input",{name:"search"}),new El("textarea",{id:"feedback"})]),{ok:true});
assert.deepEqual(inspect([new El("input",{type:"password"})]),{ok:false,reason:"protected"});
assert.deepEqual(inspect([new El("input",{type:"password"},{display:"none"}),new El("input",{type:"hidden",autocomplete:"one-time-code"})]),{ok:true});
const hiddenHost=new El("div",{}, {opacity:"0"}),hiddenChild=new El("input",{type:"password"});hiddenChild.parentElement=hiddenHost;assert.deepEqual(inspect([hiddenHost,hiddenChild]),{ok:true});
const invisibleAncestor=new El("div",{}, {visibility:"hidden"}),visibleOverride=new El("input",{type:"password"},{visibility:"visible"});visibleOverride.parentElement=invisibleAncestor;
assert.deepEqual(inspect([invisibleAncestor,visibleOverride]),{ok:false,reason:"protected"},"visible child overriding ancestor visibility must veto");
for(const el of [new El("input",{autocomplete:"one-time-code"}),new El("input",{name:"verificationCode"}),new El("input",{id:"cardNumber"}),new El("input",{autocomplete:"section-checkout cc-number"}),new El("select",{placeholder:"Card expiry"}),new El("input",{name:"bank_account_number"})]){
 assert.deepEqual(inspect([el]),{ok:false,reason:"protected"},JSON.stringify(el.attrs));
}
const label=new El("label"),field=new El("input",{id:"ordinary"});
label.textNodes=[{parentElement:label,nodeValue:"One-time verification code"}];field.labels=[label];assert.deepEqual(inspect([label,field]),{ok:false,reason:"protected"});
for(const value of ["One‑time passcode","TOTP","HOTP"]){const otp=new El("input",{"aria-label":value});assert.deepEqual(inspect([otp]),{ok:false,reason:"protected"});}
const wrapper=new El("label"),textArea=new El("textarea");textArea.parentElement=wrapper;wrapper.textNodes=[{parentElement:wrapper,nodeValue:"Feedback"},{parentElement:textArea,nodeValue:"password OTP card number"}];textArea.labels=[wrapper];assert.deepEqual(inspect([wrapper,textArea]),{ok:true},"textarea default content is never label metadata");
const host=new El("x-credential"),inner=new El("input",{type:"password"});host.shadowRoot=new FakeShadow([inner],host);assert.deepEqual(inspect([host]),{ok:false,reason:"protected"});
const opaque=new El("x-opaque");opaque.defined=true;assert.deepEqual(inspect([opaque]),{ok:false,reason:"unverified"});
const contentsOpaque=new El("x-opaque",{}, {display:"contents"});contentsOpaque.defined=true;contentsOpaque.rectWidth=0;
assert.deepEqual(inspect([contentsOpaque]),{ok:false,reason:"unverified"});
assert.deepEqual(inspect([new El("iframe")]),{ok:false,reason:"unverified"});
assert.deepEqual(inspect([new El("iframe",{}, {display:"none"})]),{ok:true});
globalThis.document=new FakeDoc([]);document.visibilityState="hidden";assert.deepEqual(proof.inspectTopbarPage(location.href),{ok:false,reason:"changed"});
document.visibilityState="visible";assert.deepEqual(proof.inspectTopbarPage("https://fixture.invalid/different"),{ok:false,reason:"changed"});
assert.equal(valueReads,0,"no control value was read");
console.log("PASS experimental URL gate; ordinary page allowed, visible password/OTP/payment/embedded/opaque controls blocked, hidden fields omitted; no control values read.");

const evt=()=>{const listeners=[];return {addListener:f=>listeners.push(f),fire:(...args)=>{for(const f of listeners)f(...args);}}};
let created=[],closed=[],badges=[],injected=[],focus=6,docId="fixture-doc";
const tab={id:3,windowId:6,url:location.href,active:true};let live={...tab};
const runtime={id:"fixture-extension",getURL:path=>"chrome-extension://fixture-extension/"+path,onMessage:evt(),onConnect:evt(),sendMessage:async()=>{}};
globalThis.chrome={
 action:{onClicked:evt(),setBadgeText:async o=>badges.push(o),setTitle:async()=>{}},runtime,
 scripting:{executeScript:async options=>{injected.push(options);const isProof=options.func.name==="inspectTopbarPage";return [{frameId:0,documentId:docId,result:isProof?options.func(...options.args):true}];}},
 tabs:{get:async()=>live,query:async()=>[{id:88,windowId:99}],onActivated:evt(),onUpdated:evt(),onRemoved:evt(),onDetached:evt()},
 windows:{get:async id=>({id,type:"popup",state:"normal"}),getLastFocused:async()=>({id:focus,focused:true}),create:async opts=>{created.push(opts);focus=99;return {id:99,tabs:[{id:88,windowId:99}]};},remove:async win=>closed.push(win),update:async()=>({id:99}),onRemoved:evt(),onFocusChanged:evt()},
};
await load("src/background.topbar-review.ts");
const flush=()=>new Promise(r=>setTimeout(r,15));
const fire=(m,sender)=>{let response;runtime.onMessage.fire(m,sender,r=>response=r);return response;};
inspect([new El("input",{type:"password"})]);chrome.action.onClicked.fire(tab);await flush();assert.equal(created.length,0);assert.equal(badges.at(-1).text,"!");
inspect([]);chrome.action.onClicked.fire({...tab,url:"https://fixture.invalid/checkout"});await flush();assert.equal(created.length,0);
inspect([new El("input",{name:"search"})]);focus=6;chrome.action.onClicked.fire(tab);await flush();assert.equal(created.length,1);
const token=created[0].url.split("#")[1],sender={id:runtime.id,url:created[0].url,frameId:0,documentId:"control-doc",tab:{id:88,windowId:99}};
assert(fire({type:"HUSH_TOPBAR_GET",token},sender)?.grant);
assert.equal(fire({type:"HUSH_TOPBAR_CONSUME",token},sender).consumed,true);
const port={name:protocol.TOPBAR_PORT+token,sender,onDisconnect:evt(),onMessage:evt(),disconnected:false,postMessage(){},disconnect(){this.disconnected=true;this.onDisconnect.fire();}};
runtime.onConnect.fire(port);assert.equal(port.disconnected,false);
inspect([new El("input",{type:"password"},{display:"none"})]);port.onMessage.fire({type:"HUSH_TOPBAR_STATUS",status:{mic:"listening",task:"idle",silent:false}});await flush();
assert.equal(port.disconnected,false);assert(injected.some(x=>x.func.name==="updateTopbar"));
inspect([new El("input",{autocomplete:"one-time-code"})]);port.onMessage.fire({type:"HUSH_TOPBAR_HEARTBEAT"});await flush();
assert.equal(port.disconnected,true);assert(closed.includes(99));assert.equal(badges.at(-1).text,"!");assert(injected.some(x=>x.func.name==="removeTopbar"));
assert.equal(fire({type:"HUSH_TOPBAR_GET",token},sender),undefined);
console.log("PASS dev toolbar proof blocks initial protected URL/fields; safe ordinary activation succeeds; hidden credential does not veto; dynamically rendered OTP revokes trusted control/port/bar at heartbeat.");

// Per-target task access rechecks metadata as well, and informs trusted window to stop.
const target=await load("src/panel/target.ts");target.enablePanelTarget();
const bound={tabId:3,windowId:6,url:tab.url,documentId:docId,token:"task-fixture-token",issuedAt:Date.now()};
target.assignPanelTarget(bound);
let stopped=0;window.dispatchEvent=event=>{if(event.type==="hush-topbar-sensitive-page")stopped++;};
const guardedApi={tabs:{query:async o=>{assert.equal(o.windowId,6);return [tab];}},scripting:{executeScript:async o=>[{frameId:0,documentId:docId,result:o.func(...o.args)}]}};
inspect([new El("textarea",{id:"feedback"})]);assert.equal((await target.queryAuthorizedActiveTab(guardedApi)).id,3);
inspect([new El("input",{autocomplete:"cc-number"})]);await assert.rejects(()=>target.queryAuthorizedActiveTab(guardedApi),/Protected or unverified page/);assert.equal(stopped,1);
console.log("PASS per-task target metadata recheck rejects newly visible payment control and signals trusted window shutdown.");
