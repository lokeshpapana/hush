import assert from "node:assert/strict";
import {build} from "esbuild";
import {webcrypto} from "node:crypto";
if(!globalThis.crypto)Object.defineProperty(globalThis,"crypto",{value:webcrypto});
class E {
  constructor(id,label,type){this.id=id;this.name=id;this.label=label;this.type=type;this.placeholder=label;this.value="before";this.autocomplete="";this.isConnected=true;this.hidden=false;this.disabled=false;this.readOnly=false;this.maxLength=-1;this.parentElement=null;this.textContent="";this.events=[]}
  getAttribute(k){return k==="aria-label"?this.label:k==="name"?this.name:k==="autocomplete"?this.autocomplete:null}
  closest(q){return this.hidden&&q.includes("hidden")?{}:null}
  getClientRects(){return this.hidden?[]:[{}]}
  dispatchEvent(e){this.events.push(e.type)}
}
class Input extends E{}
class Textarea extends E{}
class Select extends E{}
class Button extends E{}
globalThis.HTMLElement=E;globalThis.HTMLInputElement=Input;globalThis.HTMLTextAreaElement=Textarea;globalThis.HTMLSelectElement=Select;globalThis.HTMLButtonElement=Button;
globalThis.getComputedStyle=el=>({display:el.hidden?"none":"block",visibility:"visible",opacity:"1"});
let fields=[];
const form={querySelector:()=>null,querySelectorAll:q=>q.startsWith("input")?fields.filter(r=>r instanceof Input && r.type!=="password"):q==="textarea"?fields.filter(r=>r instanceof Textarea):q==="select"?[]:[]};
const body={cloneNode:()=>({querySelectorAll:()=>[],textContent:"Fixture public text"})};
globalThis.document={title:"Synthetic fixture",body,visibilityState:"visible",querySelector:()=>null,
 querySelectorAll:q=>q==="form"?[form]:q==="input"?fields.filter(x=>x instanceof Input):q==="[id]"?fields:q==="input, textarea, select"?fields:[],
 getElementsByName:name=>fields.filter(x=>x.name===name),getElementById:id=>fields.find(x=>x.id===id),addEventListener(){}};
globalThis.location={href:"https://fixture.invalid/form",protocol:"https:",hostname:"fixture.invalid",pathname:"/form"};
globalThis.window={location,getSelection:()=>null,addEventListener(){}};window.top=window;
let handlers=[];
globalThis.chrome={runtime:{id:"fixture-extension",onMessage:{addListener:f=>handlers.push(f)}}};
const built=await build({entryPoints:["src/content-script.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {extractPageContext,autoFillForm}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
const safe=new Input("feedback","Feedback","text"), secret=new Input("secret","API key","text"), ro=new Input("readonly","Readonly note","text");ro.readOnly=true;
const password=new Input("password","Password","password");
fields=[safe,secret,ro,password];
assert.throws(()=>extractPageContext(),/credential/);
assert.equal(autoFillForm([{fieldId:"password",value:"bad"}]).filled,0);
assert.equal(password.value,"before");
fields=[safe,secret,ro];
const ctx=extractPageContext();assert.deepEqual(ctx.forms[0].fields.map(x=>x.id),["feedback"]);
let result=autoFillForm([{fieldId:"feedback",value:"reviewed"},{fieldId:"secret",value:"blocked"},{fieldId:"readonly",value:"blocked"}]);
assert.equal(result.filled,1);assert.equal(safe.value,"reviewed");assert.equal(secret.value,"before");assert.equal(ro.value,"before");
assert.equal(autoFillForm([{fieldId:"feedback",value:"not reviewed"}]).filled,0);
extractPageContext();safe.value="user change";assert.equal(autoFillForm([{fieldId:"feedback",value:"blocked"}]).filled,0);assert.equal(safe.value,"user change");
extractPageContext();location.href="https://fixture.invalid/other";assert.equal(autoFillForm([{fieldId:"feedback",value:"wrong page"}]).filled,0);
assert.equal(handlers[0]({type:"HUSH_EXTRACT"},{id:"other"},()=>assert.fail("untrusted message")),false);
console.log("PASS legacy credential screen, sensitive/readonly field omission, exact reviewed field, single-use, stale field/navigation, external sender (synthetic DOM).");
const {outputFiles:ui}=await build({entryPoints:["src/lib/legacyAutofill.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {legacyAutofillFailure}=await import("data:text/javascript;base64,"+Buffer.from(ui[0].text).toString("base64"));
const partial=legacyAutofillFailure({filled:1,error:"Value exceeds maxlength."});
assert.match(partial,/Filled 1 field before stopping/);
assert.match(partial,/Value exceeds maxlength/);
assert.match(partial,/extract fresh suggestions before retrying/);
assert.match(legacyAutofillFailure({filled:0,error:"Review consumed"}),/Review consumed/);
assert.match(legacyAutofillFailure(undefined,"Page inaccessible"),/Page inaccessible/);
console.log("PASS legacy partial/failed review receipts explicitly preserve fill count and require fresh extraction.");
