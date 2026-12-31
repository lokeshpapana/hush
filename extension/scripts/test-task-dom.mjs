// This synthetic DOM is intentionally minimal: tests the actual task module's write/rollback boundaries,
// not actual browser compatibility. No page or provider data is accessed.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { webcrypto } from "node:crypto";
if (!globalThis.crypto) Object.defineProperty(globalThis,"crypto",{value:webcrypto});
class Element {
  constructor(label){this.label=label; this.id=label; this.isConnected=true; this.parentElement=null; this._value="old"; this.type="text"; this.maxLength=-1; this.events=[]; this.eventNames=[];}
  get value(){return this._value;} set value(v){this._value=v;}
  getAttribute(k){return k==="aria-label"?this.label:(k==="autocomplete"?this.autocomplete||null:null);}
  getClientRects(){return [{}];} closest(){return null;}
  dispatchEvent(e){this.eventNames.push(e.type);if(e.type==="input"){this.events.push(this.value); this.oninput?.();}}
}
globalThis.HTMLElement=Element;
globalThis.HTMLInputElement=Element;
globalThis.HTMLTextAreaElement=class extends Element {};
globalThis.getComputedStyle=()=>({display:"block",visibility:"visible",opacity:"1"});
globalThis.location={href:"https://fixture.invalid/one"};
globalThis.window={getSelection:()=>null};
let fields=[],tables=[];
globalThis.document={title:"Fixture",body:null,querySelector:()=>null,querySelectorAll:(q)=>q==="table"?tables:fields};
const built=await build({entryPoints:["src/task/dom.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const { scan, scanProfile, apply, undoChanges, exportTable }=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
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
// Explicit action-first path must remain subject to document, password and route guards.
snap=reset();
receipt=await apply(snap.id,edits,false,true);
assert.equal(receipt.ok,true);assert.deepEqual(fields.map(f=>f.value),["new","new"]);
assert.equal((await undoChanges(receipt.undoId)).ok,true);
snap=reset();fields.push(Object.assign(new Element("Password"),{type:"password"}));
receipt=await apply(snap.id,edits,false,true);assert.equal(receipt.ok,false);assert.equal(fields[0].value,"old");
snap=reset();location.href="https://fixture.invalid/login";snap=scan();
receipt=await apply(snap.id,edits,false,true);assert.equal(receipt.ok,false);assert.equal(fields[0].value,"old");
console.log("Action-first exact apply/undo and protected document refusal passed.");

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

snap=reset();
const noSubmit=fields.map(el=>el.events);
assert.equal(noSubmit.flat().length,0);
receipt=await apply(snap.id,edits);
assert.equal(receipt.ok,true);
assert.deepEqual(fields.map(x=>x.value),["new","new"]);
assert.equal((await undoChanges(receipt.undoId)).ok,true);
assert.deepEqual(fields.map(x=>x.value),["old","old"]);
assert.deepEqual(fields.map(x=>x.eventNames),[["input","change","input","change"],["input","change","input","change"]],"only expected edit events, no submit");
const cell=(text)=>Object.assign(new Element("cell"),{innerText:text});
const row=(...data)=>Object.assign(new Element("row"),{cells:data.map(cell)});
tables=[Object.assign(new Element("Inventory"),{caption:{textContent:"Inventory"},rows:[row("Item","Qty"),row('Widget, "special"',"7"),row("=2+2","9")]})];
snap=scan();
const csv=exportTable(snap.id,snap.tables[0].id);
assert.equal(csv.ok,true);
assert.equal(csv.text,`"Item","Qty"\r\n"Widget, ""special""","7"\r\n"'=2+2","9"\r\n`);
tables[0].rows[2].cells[1].innerText="10";
assert.equal(exportTable(snap.id,snap.tables[0].id).ok,false);
console.log("Exact apply/readback/undo and byte-for-byte CSV export with formula escaping passed (synthetic DOM).");

// Source/selection cap is now measured in code points, not UTF-16 units.
const sourceBoundary="a".repeat(5999)+"😀";
const visibleParent=new Element("article");
document.body=visibleParent;
globalThis.NodeFilter={SHOW_TEXT:4};
document.createTreeWalker=()=>{let done=false;return {nextNode(){if(done)return null;done=true;return {parentElement:visibleParent,textContent:sourceBoundary+"b"};}};};
window.getSelection=()=>({anchorNode:{parentElement:visibleParent},focusNode:{parentElement:visibleParent},toString:()=>sourceBoundary+"b"});
snap=scan();
assert.equal(snap.pageText,sourceBoundary);
assert.equal(snap.selectedText,sourceBoundary);
assert.equal(Array.from(snap.pageText).length,6000);
console.log("Source and selected text preserve complete Unicode code points at the 6000-character cap.");

// Separate profile mode uses exact preview; generic tasks remain protected.
location.href="https://fixture.invalid/contact";
fields=[new Element("Full name"),new Element("Email"),new Element("College")];
fields[1].type="email";
let profile=scanProfile();
assert.equal(profile.origin,"https://fixture.invalid");
assert.deepEqual(profile.snapshot.fields.map(f=>f.label),["Full name","Email","College"]);
assert.equal(profile.snapshot.pageText,"");
assert.equal(profile.snapshot.selectedText,"");
assert.deepEqual(profile.snapshot.tables,[]);
const profileEdits=[{fieldId:profile.snapshot.fields[0].id,value:"Sample Person"},{fieldId:profile.snapshot.fields[1].id,value:"sample@example.test"}];
assert.equal((await apply(profile.snapshot.id,profileEdits)).ok,false,"ordinary task cannot use profile snapshot");
const pr=await apply(profile.snapshot.id,profileEdits,true);
assert.equal(pr.ok,true);assert.equal(fields[0].value,"Sample Person");assert.equal(fields[1].value,"sample@example.test");
assert.equal((await undoChanges(pr.undoId)).ok,true);
assert.equal(fields[0].value,"old");
profile=scanProfile();fields[0].type="password";
assert.equal((await apply(profile.snapshot.id,profileEdits,true)).ok,false);
assert.throws(()=>scanProfile(),/paused/);
fields=[new Element("Full name"),new Element("Passport number"),new Element("College")];
profile=scanProfile();assert.deepEqual(profile.snapshot.fields.map(f=>f.label),["Full name","College"]);
location.href="https://fixture.invalid/checkout";
assert.throws(()=>scanProfile(),/paused/);
location.href="https://fixture.invalid/contact";fields=[new Element("Credit card number"),new Element("City")];
assert.throws(()=>scanProfile(),/paused/);
console.log("Profile exact review, separate authorization, undo, credentials and payment protection passed (synthetic DOM).");

// OTP labels and explicit autocomplete stay outside both profile scan and normal tasks.
location.href="https://fixture.invalid/challenge";
for(const label of ["One-time code","One‑time code","TOTP","HOTP","Two-factor code","One time code","oneTimeCode","2FA code","SMS code","Authenticator code"]){
 fields=[new Element(label),new Element("College")];
 assert.throws(()=>scanProfile(),/paused/);
 assert(!scan().fields.some(f=>f.label===label));
}
fields=[new Element("Response"),new Element("College")];fields[0].autocomplete="one-time-code";
assert.throws(()=>scanProfile(),/paused/);
assert(!scan().fields.some(f=>f.label==="Response"));
// Re-check credentials added/changed after review and before any write.
fields=[new Element("College")];
profile=scanProfile();fields[0].autocomplete="one-time-code";
assert.equal((await apply(profile.snapshot.id,[{fieldId:profile.snapshot.fields[0].id,value:"123456"}],true)).ok,false);
assert.equal(fields[0].value,"old");
// Duplicate aliases must be ambiguous even on separate 20-field review batches.
fields=[new Element("Full name"),...Array.from({length:19},(_,i)=>new Element("Detail "+i)),new Element("Your name")];
const p1=scanProfile(),p2=scanProfile(p1.nextOffset);
assert.equal(p1.snapshot.fields.length,20);assert.equal(p2.snapshot.fields.length,1);
assert.equal(p1.snapshot.fields[0].profileAmbiguous,true);
assert.equal(p2.snapshot.fields[0].profileAmbiguous,true);
assert(p1.snapshot.fields.slice(1).every(f=>f.profileAmbiguous===false));
console.log("OTP labels/autocomplete and document-wide cross-batch alias ambiguity passed.");
