import {useEffect,useRef,useState} from "react";
import {inspectEngine,generateText,providerLabel,resolveProviderRoutes,type EngineDescriptor,type ModelResult} from "../task/model";
import {VoiceControl} from "../task/VoiceControl";
import {SpeakControl} from "../task/SpeakControl";
import {parseJobs,runJobs} from "./model-queue";

type Review={engine:EngineDescriptor;jobs:string[]};
type Result={job:string;result:ModelResult};
export function ModelQueue({onBusyChange, disabled=false}:{onBusyChange?: (busy:boolean)=>void; disabled?:boolean}={}){
  const [raw,setRaw]=useState("");
  const [review,setReview]=useState<Review|null>(null);
  const [code,setCode]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [results,setResults]=useState<Result[]>([]);
  const stop=useRef(false),alive=useRef(false),locked=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;stop.current=true;}},[]);
  async function prepare(){
    if(locked.current||disabled)return;locked.current=true;setBusy(true);onBusyChange?.(true);setNotice("");
    try{
      const jobs=parseJobs(raw);
      const engine=await inspectEngine();
      if(alive.current){setReview({engine,jobs});setResults([]);setNotice("Review each exact job and its model destinations.");}
    }catch(e){if(alive.current)setNotice(e instanceof Error?e.message:"Unable to prepare queue.")}
    finally{locked.current=false;if(alive.current){setBusy(false);onBusyChange?.(false)}}
  }
  async function run(){
    if(!review||locked.current||disabled)return;
    if(review.engine.requiresPairing&&!code.trim()){setNotice("Enter the local pairing code first.");return}
    const approved=review;
    const pairingCode=code.trim();
    locked.current=true;stop.current=false;setBusy(true);onBusyChange?.(true);setResults([]);setReview(null);setCode("");
    try{
      const receipt=await runJobs(approved.jobs,async job=>{
        if(alive.current)setNotice("Working on the next approved text task…");
        return generateText(approved.engine,"answer",job,"",approved.engine.requiresConsent?
          {confirmed:true,includePageContext:false,pairingCode,...(approved.engine.routes?{routeReviewed:true as const}:{})}:undefined)
      },()=>stop.current||!alive.current,(job,result)=>{if(alive.current)setResults(old=>[...old,{job,result}])});
      if(alive.current)setNotice(`${receipt.completed} text tasks completed${receipt.stopped?" before stopping":"."} No browser actions were executed.`);
    }catch(e){if(alive.current)setNotice("Queue stopped. "+(e instanceof Error?e.message:"Result not verified."))}
    finally{locked.current=false;if(alive.current){setBusy(false);onBusyChange?.(false)}}
  }
  return <div className="hush-task-card" aria-label="Text work queue">
    <h2>Queue text jobs</h2>
    <p>Answers and drafts run one by one. The next task starts only after a verified response; no page data or browser action is included.</p>
    <label htmlFor="hush-model-queue">One text task per line</label>
    <textarea id="hush-model-queue" rows={4} value={raw} disabled={disabled||busy||!!review} onChange={e=>setRaw(e.target.value)} placeholder={"Explain a short topic\nCompare two methods\nResearch a public question"}/>
    <VoiceControl disabled={disabled||busy||!!review} reviewLabel="Review text queue" onTranscript={t=>setRaw(old=>old.trim()?old.trim()+"\n"+t:t)}/>
    {!review&&!busy&&<button disabled={disabled||!raw.trim()} onClick={()=>void prepare()}>Review text queue</button>}
    {review&&<>
      <p>Exact approved jobs and ordered provider routes:</p>
      {review.jobs.map((job,i)=><div className="hush-task-item" key={i}><strong>{i+1}. {job}</strong><ol>{(review.engine.routes?resolveProviderRoutes(review.engine.routes,job):[{provider:review.engine.provider,model:review.engine.model}]).map(r=><li key={r.provider}>{providerLabel(r.provider)} · {r.model}</li>)}</ol></div>)}
      {review.engine.requiresPairing&&<><p>Each listed provider may receive only that job text, using configured free-only accounts.</p><label htmlFor="hush-queue-code">Temporary local pairing code</label><input id="hush-queue-code" className="hush-task-pairing" autoComplete="off" type="password" value={code} maxLength={128} onChange={e=>setCode(e.target.value)}/></>}
      <button className="hush-task-primary" disabled={disabled||(review.engine.requiresPairing&&!code.trim())} onClick={()=>void run()}>Approve exact text queue</button>
      <button onClick={()=>{setReview(null);setCode("");setNotice("Cancelled. No text sent.");}}>Cancel</button>
    </>}
    {busy&&<button onClick={()=>{stop.current=true;setNotice("Stopping after the current approved request. No further task will start.");}}>Stop after current job</button>}
    {notice&&<p role="status">{notice}</p>}
    {results.map((entry,i)=><details key={i} open={i===results.length-1}><summary>{i+1}. Completed via {providerLabel(entry.result.engine.provider)}</summary><pre className="hush-task-output">{entry.result.text}</pre><SpeakControl text={entry.result.text} disabled={busy}/><button disabled={busy} onClick={()=>setResults(old=>old.filter((_,j)=>j!==i))}>Dismiss response</button></details>)}
    {!busy&&results.length>0&&<button onClick={()=>{setResults([]);setNotice("");}}>Dismiss summary</button>}
  </div>
}
