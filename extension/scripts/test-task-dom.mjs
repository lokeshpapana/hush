// This synthetic DOM is intentionally minimal: tests the actual task module's write/rollback boundaries,
// not actual browser compatibility. No page or provider data is accessed.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) Object.defineProperty(globalThis,"crypto",{value:webcrypto});
class Element {
  constructor(label){this.label=label; this.id=label; this.isConnected=true; this.parentElement=null; this._value="old"; this.type="text"; this.maxLength=-1; this.events=[];}
  get value(){return this._value;} set value(v){this._value=v;}
  getAttribute(k){return k==="aria-label"?this.label:null;}
  getClientRects(){return [{}];} closest(){return null;}
  dispatchEvent(e){if(e.type==="input"){this.events.push(this.value); this.oninput?.();}}
}
globalThis.HTMLElement=Element;
globalThis.HTMLInputElement=Element;
globalThis.HTMLTextAreaElement=class extends Element {};
globalThis.getComputedStyle=()=>({display:"block",visibility:"visible",opacity:"1"});
globalThis.location={href:"https://fixture.invalid/one"};
globalThis.window={getSelection:()=>null};
let fields=[];
globalThis.document={title:"Fixture",body:null,querySelector:()=>null,querySelectorAll:(q)=>q==="table"?[]:fields};
const built=await build({entryPoints:["src/task/dom.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const { scan, apply, undoChanges }=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
const reset=()=>{location.href="https://fixture.invalid/one";fields=[new Element("Feedback"),new Element("Subject")];return scan();};
const edits=[{fieldId:"field-1",value:"new"},{fieldId:"field-2",value:"new"}];
let snap=reset();
fields[0].oninput=()=>{location.href="https://fixture.invalid/two";};
let receipt=await apply(snap.id,edits);
assert.equal(receipt.ok,false);assert.equal(receipt.rollbackFailed,true);
assert.deepEqual(fields.map(x=>x.events),[["new"],[]],"no writes, including rollback, after navigation");
snap=reset();
fields[0].oninput=()=>{if(fields[0].value==="new")setTimeout(()=>{location.href="https://fixture.invalid/two";},5);};
receipt=await apply(snap.id,edits);assert.equal(receipt.ok,false);assert.equal(receipt.rollbackFailed,true);
snap=reset();
fields[1].oninput=()=>{if(fields[1].value==="new")fields[1].value="old";};
fields[0].oninput=()=>{if(fields[0].value==="old")setTimeout(()=>{fields[0].value="site changed";},5);};
receipt=await apply(snap.id,edits);assert.equal(receipt.ok,false);assert.equal(receipt.rollbackFailed,true);
snap=reset();
fields[1].oninput=()=>{if(fields[1].value==="new")fields[1].value="old";};
receipt=await apply(snap.id,edits);assert.equal(receipt.ok,false);assert.equal(receipt.rollbackFailed,false);
snap=reset();
receipt=await apply(snap.id,edits);assert.equal(receipt.ok,true);
fields[1].oninput=()=>{location.href="https://fixture.invalid/two";};
const undone=await undoChanges(receipt.undoId);assert.equal(undone.ok,false);assert.equal(fields[0].value,"new");
snap=reset();
receipt=await apply(snap.id,edits);assert.equal(receipt.ok,true);
fields[1].oninput=()=>{setTimeout(()=>{location.href="https://fixture.invalid/two";},5);};
assert.equal((await undoChanges(receipt.undoId)).ok,false);
console.log("6 synthetic DOM transaction/navigation/rollback checks passed.");
// Browser DOM limits remain UTF-16, while Hush's user-level cap is Unicode code points.
const boundary="a".repeat(1999)+"😀";
snap=reset();
receipt=await apply(snap.id,[{fieldId:"field-1",value:boundary}]);
assert.equal(receipt.ok,true,"2000 complete Unicode code points must apply to unrestricted field");
assert.equal(fields[0].value,boundary);
assert.equal((await undoChanges(receipt.undoId)).ok,true);
snap=reset();
receipt=await apply(snap.id,[{fieldId:"field-1",value:boundary+"b"}]);
assert.equal(receipt.ok,false);assert.equal(fields[0].value,"old");
snap=reset();fields[0].maxLength=2000;
receipt=await apply(snap.id,[{fieldId:"field-1",value:boundary}]);
assert.equal(receipt.ok,false,"HTML maxLength remains native UTF-16");
assert.equal(fields[0].value,"old");
console.log("Unicode edit cap and native HTML maxLength regressions passed.");
