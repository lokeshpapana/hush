import assert from "node:assert/strict";
import { build } from "esbuild";
import { webcrypto } from "node:crypto";
if(!globalThis.crypto)Object.defineProperty(globalThis,"crypto",{value:webcrypto});
let hit=null, cover=false, cursor=null, fields=[], controls=[], points=[];
class Element {
  constructor(tag,label="",attrs={}){this.tagName=tag.toUpperCase();this.innerText=label;this.textContent=label;this.attrs={...attrs};this.id=attrs.id||"";this.style={};this.isConnected=true;this.parentElement=null;this.children=[];this.clicks=0;this.hidden=false;}
  getAttribute(k){return this.attrs[k]??null;}
  setAttribute(k,v){this.attrs[k]=v;}
  hasAttribute(k){return k in this.attrs;}
  closest(q){if(q.includes("form")&&this.inForm)return {};if(q.includes("tablist")&&this.tablist)return {};if(this.hidden&&q.includes("hidden"))return {};return null;}
  getClientRects(){return this.hidden?[]:[{}];}
  getBoundingClientRect(){return {left:20,top:20,right:120,bottom:70};}
  scrollIntoView(){hit=this;}
  contains(e){return e===this||this.children.includes(e);}
  append(...els){this.children.push(...els);for(const el of els)el.parentElement=this;if(els.some(e=>e.attrs["data-hush-guide-cursor"]))cursor=els.find(e=>e.attrs["data-hush-guide-cursor"]);}
  attachShadow(){return new Element("shadow");}
  remove(){this.isConnected=false;if(cursor===this)cursor=null;}
  querySelector(sel){return this.children.find(e=>e.tagName===sel.toUpperCase())||null;}
  click(){this.clicks++;if(this.parentElement instanceof Details)this.parentElement.open=!this.parentElement.open;else if(this.getAttribute("aria-expanded")!==null)this.setAttribute("aria-expanded",this.getAttribute("aria-expanded")==="true"?"false":"true");else if(this.getAttribute("aria-selected")!==null)this.setAttribute("aria-selected","true");}
}
class Input extends Element {constructor(label,value="Old"){super("input",label,{"aria-label":label});this._value=value;this.type="text";this.maxLength=-1;this.labels=[];this.disabled=false;this.readOnly=false;this.events=[];}get value(){return this._value;}set value(v){this._value=v;}dispatchEvent(e){this.events.push(e.type);}}
class Textarea extends Input{}
class Button extends Element{constructor(label,attrs={}){super("button",label,attrs);this.type="button";this.form=null;this.disabled=false;}}
class Details extends Element{constructor(label){super("details");this.open=false;this.summary=new Element("summary",label);this.append(this.summary);}}
globalThis.HTMLElement=Element;globalThis.HTMLInputElement=Input;globalThis.HTMLTextAreaElement=Textarea;globalThis.HTMLButtonElement=Button;globalThis.HTMLDetailsElement=Details;
globalThis.getComputedStyle=el=>({display:el.hidden?"none":"block",visibility:"visible",opacity:"1"});
globalThis.location={href:"https://fixture.invalid/guide",protocol:"https:",hostname:"fixture.invalid",pathname:"/guide"};
globalThis.innerHeight=700;globalThis.innerWidth=900;globalThis.window={scrollY:0, getSelection:()=>null,scrollBy:({top})=>{window.scrollY=Math.max(0,window.scrollY+top);},addEventListener(){}};
window.top=window;
globalThis.document={title:"Fixture",body:null,visibilityState:"visible",documentElement:new Element("html"),
 querySelector:()=>null, querySelectorAll:q=>q==="table"?[]:q.startsWith("input")?fields:q.startsWith("summary")?controls:points,
 getElementById:id=>id==="panel"?new Element("div"):null,elementFromPoint:()=>cover?new Element("div"):hit,
 createElement:tag=>new Element(tag),addEventListener(){}};
const {outputFiles}=await build({stdin:{contents:"export * from './src/guide/dom'; export {scan} from './src/task/dom';",resolveDir:process.cwd(),loader:"ts"},define:{__HUSH_TEXT_ONLY__:"true"},bundle:true,write:false,platform:"node",format:"esm"});
const g=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const {outputFiles:pf}=await build({entryPoints:["src/guide/steps.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const parser=await import("data:text/javascript;base64,"+Buffer.from(pf[0].text).toString("base64"));
const parsed=parser.parseSteps("1. Point to Overview\n2. Click Details\n3. Fill Feedback with Great work\n4. Scroll down");
assert.equal(parsed.steps.length,4);assert.equal(parser.parseSteps("Click Details\nSubmit the form").steps.length,0);
assert.equal(parser.parseSteps("Scroll down\n".repeat(9)).steps.length,0);
assert.equal(parser.parseSteps("Fill Feedback with "+ "x".repeat(2001)).steps.length,0);
const details=new Details("Details"), duplicateA=new Details("Duplicate"), duplicateB=new Details("Duplicate");
const tab=new Button("Inventory",{"aria-controls":"panel","aria-selected":"false",role:"tab"});tab.tablist=true;
const buy=new Button("Buy",{"aria-controls":"panel","aria-expanded":"false"});
const generic=new Button("Ordinary");const formButton=new Button("Form details",{"aria-controls":"panel","aria-expanded":"false"});formButton.inForm=true;
controls=[details.summary,duplicateA.summary,duplicateB.summary,tab,buy,generic,formButton];
const heading=new Element("h1","Overview");points=[heading,...controls];
const feedback=new Input("Feedback"), pwd=new Input("Password");pwd.type="password";fields=[feedback,pwd];
let p=await g.previewStep({kind:"point",label:"Overview"});assert(p.ok && cursor);
const key=p.pageKey;let r=await g.executeStep(p.token);assert(r.ok);assert.equal(heading.clicks,0);
p=await g.previewStep({kind:"click",label:"Details"},key);assert.equal(details.open,false);assert(p.ok);
r=await g.executeStep(p.token);assert(r.ok);assert.equal(details.open,true);assert.equal(details.summary.clicks,1);
assert.equal((await g.executeStep(p.token)).ok,false);assert.equal(details.summary.clicks,1);
p=await g.previewStep({kind:"click",label:"Inventory"},key);assert(p.ok);assert.equal(tab.getAttribute("aria-selected"),"false");
assert((await g.executeStep(p.token)).ok);assert.equal(tab.getAttribute("aria-selected"),"true");
p=await g.previewStep({kind:"fill",label:"Feedback",value:"Great work"},key);assert(p.ok);assert.equal(feedback.value,"Old");
r=await g.executeStep(p.token);assert(r.ok && r.undoId);assert.equal(feedback.value,"Great work");
p=await g.previewStep({kind:"scroll",direction:"down"},key);assert(p.ok);assert((await g.executeStep(p.token)).ok);assert(window.scrollY>0);
for(const label of ["Duplicate","Buy","Ordinary","Form details","Missing","Submit"]){assert.equal((await g.previewStep({kind:"click",label},key)).ok,false);}
assert.equal((await g.previewStep({kind:"fill",label:"Password",value:"bad"},key)).ok,false);assert.equal(pwd.value,"Old");
assert.equal(buy.clicks+generic.clicks+formButton.clicks,0);
p=await g.previewStep({kind:"click",label:"Details"},key);assert(p.ok);details.open=false;
assert.equal((await g.executeStep(p.token)).ok,false);assert.equal(details.summary.clicks,1);
p=await g.previewStep({kind:"fill",label:"Feedback",value:"Stale"},key);assert(p.ok);feedback.value="User changed";assert.equal((await g.executeStep(p.token)).ok,false);assert.equal(feedback.value,"User changed");
cover=true;assert.equal((await g.previewStep({kind:"point",label:"Overview"},key)).ok,false);cover=false;
location.href="https://fixture.invalid/new";assert.equal((await g.previewStep({kind:"click",label:"Details"},key)).ok,false);
location.hostname="microsoftedge.microsoft.com";assert.equal((await g.previewStep({kind:"scroll",direction:"down"})).ok,false);
console.log("PASS deterministic guide parser, 5 reviewed actions, one-use token, 7 forbidden target/credential guards, stale field/control, covered target, navigation and store restriction (synthetic DOM).");

// Full label screening: a stale suffix must not be hidden by a truncated prefix.
location.hostname="fixture.invalid";location.href="https://fixture.invalid/guide";
const bounded=new Details("a".repeat(120));controls=[bounded.summary];points=[bounded.summary];
p=await g.previewStep({kind:"click",label:"a".repeat(120)});assert(p.ok);
bounded.summary.innerText=bounded.summary.textContent="a".repeat(120)+" Delete account";
assert.equal((await g.executeStep(p.token)).ok,false);assert.equal(bounded.summary.clicks,0);
assert.equal((await g.previewStep({kind:"click",label:"a".repeat(120)})).ok,false);
assert.equal(JSON.parse(g.discoverGuideTargets().labels).controls.length,0);
const unicodeLabel="a".repeat(119)+"😀";
bounded.summary.innerText=bounded.summary.textContent=unicodeLabel;
p=await g.previewStep({kind:"click",label:unicodeLabel});assert(p.ok);
assert((await g.executeStep(p.token)).ok);assert.equal(bounded.summary.clicks,1);
console.log("PASS guide full normalized labels: stale blocked suffix and over-limit rejected, complete 120-code-point Unicode label accepted.");

// Text-only cursor highlights a current, exact reviewed field, without mutating it.
let messages=[];
globalThis.chrome={runtime:{id:"fixture-extension",onMessage:{addListener(fn){messages.push(fn);}}}};
g.registerGuideHandlers();
feedback.value="Existing";fields=[feedback,pwd];hit=feedback;location.href="https://fixture.invalid/guide";
const snap=g.scan(),safe=snap.fields.find(f=>f.label==="Feedback");
assert(safe);assert(!snap.fields.some(f=>f.label==="Password"));
function msg(type,params={},sender="fixture-extension"){let result;messages[0]({type,...params},{id:sender},r=>result=r);return result}
assert.equal(msg("HUSH_TASK_POINT",{snapshotId:snap.id,fieldId:safe.id},"foreign"),undefined);
assert.equal(msg("HUSH_TASK_POINT",{snapshotId:"stale",fieldId:safe.id}).ok,false);
assert.equal(msg("HUSH_TASK_POINT",{snapshotId:snap.id,fieldId:safe.id}).ok,true);
assert(cursor);assert.equal(feedback.value,"Existing");assert.equal(feedback.clicks,0);
assert.equal(msg("HUSH_TASK_CURSOR_CLEAR").ok,true);assert.equal(cursor,null);
feedback.value="Changed by user";
assert.equal(msg("HUSH_TASK_POINT",{snapshotId:snap.id,fieldId:safe.id}).ok,false);
console.log("PASS text-only cursor: exact reviewed field, foreign/stale refusal, no edit/click, cancel removes cursor.");
