import {guardPanelTab,scopedSendMessage,scopedExecuteScript} from "../panel/target";
import {useEffect,useRef,useState} from "react";
import {createVault,deleteVault,hasVault,saveVault,unlockVault,type Unlocked} from "./vault";
import {allowedProfileValue,classifyProfileFields,profileKey,validateEntries,type ProfileEntry} from "./policy";
import type {Snapshot,Receipt} from "../task/types";
import type {UndoRef} from "../task/TaskPanel";

const api=(globalThis as typeof globalThis & {browser?:typeof chrome}).browser??chrome;
const defaults=["Full name","Email","Phone","Address","City","Organization"].map(label=>({label,value:""}));
type FieldReview=ReturnType<typeof classifyProfileFields>[number];
type Review={tab:number;origin:string;snapshot:Snapshot;fields:FieldReview[];nextOffset:number|null};

async function activeTab():Promise<number>{
 const [tab]=await api.tabs.query({active:true,currentWindow:true});
 guardPanelTab(tab);
 if(typeof tab?.id!=="number")throw Error("Open an ordinary form first.");
 return tab.id;
}
export function ProfilePage({undoBridge,onBusyChange,requestFill=false}:{undoBridge:{current:UndoRef|null};onBusyChange:(busy:boolean)=>void;requestFill?:boolean}){
 const [exists,setExists]=useState(()=>{try{return hasVault();}catch{return false;}});
 const [pass,setPass]=useState(""),[confirm,setConfirm]=useState("");
 const [resetConfirm,setResetConfirm]=useState(false);
 const [vault,setVault]=useState<Unlocked|null>(null);
 const [rows,setRows]=useState<ProfileEntry[]>([]);
 const [review,setReview]=useState<Review|null>(null);
 const [nextBatch,setNextBatch]=useState<{offset:number;tab:number;origin:string;pageKey:string}|null>(null);
 const [busy,setBusy]=useState(false),[note,setNote]=useState(requestFill?"Unlock your profile to review this form.":"");
 const [error,setError]=useState(false);
 const lock=useRef(false),alive=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 function report(message:string,failed=false){if(alive.current){setNote(message);setError(failed);}}
 async function perform(fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(true);onBusyChange(true);setError(false);
  try{await fn();}catch(e){report(e instanceof Error?e.message:"Profile operation failed.",true);}
  finally{lock.current=false;if(alive.current){setBusy(false);onBusyChange(false);}}
 }
 async function unlock(){
  if(!exists&&pass!==confirm)throw Error("The passphrases do not match.");
  const v=exists?await unlockVault(pass):await createVault(pass);
  if(!alive.current)return;
  setPass("");setConfirm("");setExists(true);setVault(v);
  setRows(v.entries.length?v.entries:defaults.map(x=>({...x})));
  report("Profile unlocked for this panel.");
  if(requestFill)await scan(v);
 }
 async function save(){
  if(!vault)throw Error("Unlock your profile first.");
  const next=validateEntries(rows.filter(e=>e.value.trim()!==""));
  const saved=await saveVault(vault,next);
  if(alive.current){setVault(saved);setRows(saved.entries.length?saved.entries:defaults.map(x=>({...x})));report("Saved locally in your encrypted profile.");}
 }
 function updateRow(i:number,field:keyof ProfileEntry,value:string){
  setRows(old=>old.map((entry,n)=>n===i?{...entry,[field]:value}:entry));
 }
 function clear(){
  setResetConfirm(false);setPass("");setConfirm("");setVault(null);setRows([]);setReview(null);setNextBatch(null);report("Profile locked. Saved data remains encrypted.");
 }
 function reset(){if(!resetConfirm)return;try{deleteVault();clear();setExists(false);report("All encrypted profile details deleted from this device.");}catch{report("Could not delete the profile. Try again.",true);}}
 async function scan(v=vault,offset=0){
  if(!v)throw Error("Unlock your profile first.");
  const tab=await activeTab();
  let r:{ok:boolean;snapshot?:Snapshot;origin?:string;pageKey?:string;nextOffset?:number|null;error?:string}|undefined;
  try{r=await scopedSendMessage(api, tab,{type:"HUSH_PROFILE_SCAN",offset});}catch{
    try{await scopedExecuteScript(api,tab,["src/content-script.js"]);r=await scopedSendMessage(api, tab,{type:"HUSH_PROFILE_SCAN",offset});}
    catch{throw Error("Hush cannot access this browser page.");}
  }
  if(await activeTab()!==tab)throw Error("Active page changed. Review again.");
  if(!r?.ok||!r.snapshot||!r.origin||!r.pageKey)throw Error(r?.error||"Profile fields unavailable.");
  if(offset>0&&(!nextBatch||nextBatch.tab!==tab||nextBatch.origin!==r.origin||nextBatch.pageKey!==r.pageKey))throw Error("Page changed. Start a fresh profile review.");
  if(!r.snapshot.fields.length)throw Error("No eligible ordinary text fields found. Protected fields stay manual.");
  if(alive.current){setReview({tab,origin:r.origin,snapshot:r.snapshot,fields:classifyProfileFields(r.snapshot.fields,v.entries),nextOffset:r.nextOffset??null});setNextBatch(r.nextOffset==null?null:{offset:r.nextOffset,tab,origin:r.origin,pageKey:r.pageKey});report("Review exact values. Enter or skip unfamiliar fields."+(r.nextOffset!=null?" More fields are available in the next batch.":""));}
 }
 function editField(id:string,change:Partial<FieldReview>){setReview(old=>old?{...old,fields:old.fields.map(f=>f.id===id?{...f,...change}:f)}:null);}
 async function apply(){
  if(!review||!vault)throw Error("Review the form first.");
  const active=review;
  const chosen=active.fields.filter(f=>!f.skip);
  if(chosen.length===0||chosen.some(f=>!allowedProfileValue(f.value)))throw Error("Enter or explicitly skip every unfamiliar field.");
  const saves=chosen.filter(f=>f.save);
  let next:ProfileEntry[]=[...vault.entries];
  for(const f of saves){
    const k=profileKey(f.label),existing=next.find(e=>profileKey(e.label)===k);
    if(existing&&existing.value!==f.value)throw Error("Edit the existing saved value in My details before replacing it.");
    if(!existing)next.push({label:f.label,value:f.value});
  }
  next=validateEntries(next);
  if(await activeTab()!==active.tab)throw Error("Active page changed. Review again.");
  const receipt:Receipt=await scopedSendMessage(api, active.tab,{type:"HUSH_PROFILE_APPLY",snapshotId:active.snapshot.id,mutations:chosen.map(f=>({fieldId:f.id,value:f.value}))});
  if(!receipt?.ok||!receipt.undoId)throw Error(receipt?.error||"No verified field changes.");
  undoBridge.current={tabId:active.tab,undoId:receipt.undoId};
  setReview(null);
  if(saves.length){
    try{const saved=await saveVault(vault,next);if(alive.current){setVault(saved);setRows(saved.entries);report("Filled "+receipt.applied+" reviewed fields and saved chosen new answers. No submit.");}}
    catch{report("Fields filled, but new answers were not saved. No submit.",true);}
  }else report("Filled "+receipt.applied+" reviewed fields. No submit.");
 }
 async function undo(){
  const ref=undoBridge.current;if(!ref)throw Error("No current edit to undo.");
  if(await activeTab()!==ref.tabId)throw Error("Return to the reviewed tab first.");
  const r:Receipt=await scopedSendMessage(api, ref.tabId,{type:"HUSH_TASK_UNDO",undoId:ref.undoId});
  if(!r?.ok){undoBridge.current=null;throw Error(r?.error||"Undo could not be verified.");}
  undoBridge.current=null;report("Restored "+r.applied+" verified fields.");
 }
 return <section className="hush-profile-page hush-task-panel" aria-label="My details">
  <header><h2>My details <span className="hush-profile-lock">{vault?"Unlocked":"Locked"}</span></h2><p>Private, encrypted on this device. Never sent to AI providers. Passwords, OTPs, payment or sensitive identity details stay out.</p></header>
  {!vault?<div className="hush-task-card">
   <label htmlFor="profile-pass">{exists?"Unlock passphrase":"Create a private passphrase"}</label>
   <input id="profile-pass" className="hush-task-pairing" type="password" autoComplete={exists?"current-password":"new-password"} value={pass} onChange={e=>setPass(e.target.value)} disabled={busy}/>
   {!exists&&<><small>At least 12 characters. Keep it yourself; Hush cannot recover it.</small><label htmlFor="profile-confirm">Confirm passphrase</label><input id="profile-confirm" className="hush-task-pairing" type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} disabled={busy}/></>}
   <button className="hush-task-primary" disabled={busy||!pass.trim()||(!exists&&pass!==confirm)} onClick={()=>void perform(unlock)}>{busy?"Working…":exists?"Unlock details":"Create private profile"}</button>
   {exists&&<button disabled={busy} onClick={()=>setResetConfirm(true)}>Forgot passphrase? Reset profile</button>}
  </div>:review?<div className="hush-task-card">
   <strong>Review form</strong><span className="hush-task-meta">{review.origin} · {review.snapshot.title}</span>
   <p>Check the exact values and destination. The site may autosave. Hush never submits it. Unfamiliar fields require an answer or Skip.</p>
   {review.fields.map(f=><div className="hush-profile-row" key={f.id}>
    <label htmlFor={f.id}>{f.label}{f.known?" · saved":" · needs answer"}</label>
    <input id={f.id} className="hush-task-pairing" disabled={busy||f.skip} value={f.value} onChange={e=>editField(f.id,{value:e.target.value})}/>
    <div className="hush-profile-options"><label><input type="checkbox" checked={f.skip} disabled={busy} onChange={e=>editField(f.id,{skip:e.target.checked,save:false})}/> Skip</label>
    {!f.known&&<label><input type="checkbox" checked={f.save} disabled={busy||f.skip} onChange={e=>editField(f.id,{save:e.target.checked})}/> Save for next time</label>}</div>
   </div>)}
   <button className="hush-task-primary" disabled={busy||review.fields.every(f=>f.skip)||review.fields.some(f=>!f.skip&&!allowedProfileValue(f.value))} onClick={()=>void perform(apply)}>Apply reviewed fields</button>
   {review.nextOffset!==null&&review.fields.every(f=>f.skip)&&<button disabled={busy} onClick={()=>void perform(()=>scan(vault,review.nextOffset!))}>Skip batch and review next</button>}
   <button disabled={busy} onClick={()=>{setReview(null);setNextBatch(null);report("Review cancelled; no edits.");}}>Cancel review</button>
  </div>:<>
   <div className="hush-profile-table">
    {rows.map((r,i)=><div className="hush-profile-row" key={i}><label htmlFor={"detail-key-"+i}>Detail</label><input id={"detail-key-"+i} className="hush-task-pairing" placeholder="e.g. College" value={r.label} disabled={busy} onChange={e=>updateRow(i,"label",e.target.value)}/><label htmlFor={"detail-value-"+i}>Value</label><input id={"detail-value-"+i} className="hush-task-pairing" placeholder="Enter your value" value={r.value} disabled={busy} onChange={e=>updateRow(i,"value",e.target.value)}/><button className="hush-profile-remove" disabled={busy} onClick={()=>setRows(old=>old.filter((_,n)=>n!==i))}>Remove detail</button></div>)}
   </div>
   <button disabled={busy||rows.length>=50} onClick={()=>setRows(old=>[...old,{label:"",value:""}])}>+ Add detail</button>
   <div className="hush-task-row"><button className="hush-task-primary" disabled={busy} onClick={()=>void perform(save)}>Save details</button><button disabled={busy} onClick={()=>void perform(()=>scan())}>Fill from saved details</button></div>
   {nextBatch&&<button disabled={busy} onClick={()=>void perform(()=>scan(vault,nextBatch.offset))}>Review next group of fields</button>}
   {undoBridge.current&&<button disabled={busy} onClick={()=>void perform(undo)}>Undo last edit</button>}
   <button disabled={busy} onClick={clear}>Lock profile</button>
   <button disabled={busy} onClick={()=>setResetConfirm(true)}>Delete profile</button>
  </>}
  {resetConfirm&&<div className="hush-task-card"><strong>Delete all saved details permanently?</strong><p>This cannot be undone. It does not change any website entries.</p><button disabled={busy} onClick={reset}>Delete saved profile</button><button onClick={()=>setResetConfirm(false)}>Keep profile</button></div>}
  {note&&<p className={"hush-task-notice"+(error?" hush-task-error":"")} role={error?"alert":"status"}>{note}</p>}
 </section>;
}
