import {formatPageExcerpt,type PageExcerpt} from "./groundedAnswer";
export function PageExcerptReview({result,busy,onSave,onClose,onModelDraft}:{result:PageExcerpt;busy:boolean;onSave:(text:string)=>void;onClose:()=>void;onModelDraft?:()=>void}){
  return <section className="hush-task-card" aria-label="Local page evidence">
    <h2>{result.kind==="page_summary"?"Quick local source extract":"Relevant page evidence"}</h2>
    <p>{result.question} · {result.sourceLength} bounded source characters · no model or network call</p>
    {result.status==="evidence"?<ul>{result.excerpts.map((e,i)=><li key={i}>{e}</li>)}</ul>:<p>No relevant source excerpt found. Hush cannot verify an answer from this text.</p>}
    <small>These are exact excerpts, not a complete summary or independently verified answer. Check the original page.</small>
    <button className="hush-task-primary" disabled={busy} onClick={()=>onSave(formatPageExcerpt(result))}>Save page evidence</button>
    {onModelDraft&&<button disabled={busy} onClick={onModelDraft}>Review optional model draft</button>}
    <button disabled={busy} onClick={onClose}>Close reply</button>
  </section>;
}
