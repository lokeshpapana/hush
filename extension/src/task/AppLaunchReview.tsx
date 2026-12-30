import {useState,useRef,useEffect} from "react";
import {friendlyReviewEdition,managedPair} from "./managedConnection";
import {nativeAppLabels,validateAppApproval,type AppApproval,type NativeApp} from "./nativeApps";
export function AppLaunchReview({app,busy,onApprove,onCancel}:{app:NativeApp;busy:boolean;onApprove:(approval:AppApproval)=>void;onCancel:()=>void}){
  const [code,setCode]=useState("");const [notice,setNotice]=useState("");const pending=useRef(false),generation=useRef(0);const [connecting,setConnecting]=useState(false);
  useEffect(()=>()=>{generation.current++;},[]);
  async function approve(){if(pending.current||busy)return;pending.current=true;const stamp=++generation.current;setConnecting(true);
    try{const a:AppApproval={app,pairingCode:friendlyReviewEdition?await managedPair("action"):code.trim(),confirmed:true,localOnly:true};if(stamp!==generation.current)return;validateAppApproval(a);setCode("");setNotice("");onApprove(a);}
    catch(e){if(stamp===generation.current)setNotice(e instanceof Error?e.message:"Review the local app launch.");}finally{if(stamp===generation.current){pending.current=false;setConnecting(false);}}
  }
  return <section className="hush-task-card" aria-label="Local app launch approval">
    <h2>Open {nativeAppLabels[app]}?</h2>
    <p>The optional paired Windows companion can request opening this fixed Windows app. No shell commands, document access, typing or remote service is involved. The launch may move focus to the app and end this Hush page session.</p>
    {!friendlyReviewEdition&&<><label htmlFor="hush-native-app-pair">Temporary pairing code</label>
    <input id="hush-native-app-pair" type="password" autoComplete="off" spellCheck={false} value={code} maxLength={128} disabled={busy} onChange={e=>setCode(e.target.value)}/></>}
    <button className="hush-task-primary" disabled={busy||connecting||(!friendlyReviewEdition&&!code.trim())} onClick={()=>void approve()}>{busy?"Requesting launch…":"Open "+nativeAppLabels[app]}</button>
    <button disabled={busy} onClick={()=>{generation.current++;onCancel();}}>Cancel</button>
    {notice&&<p role="alert">{notice}</p>}
  </section>;
}
