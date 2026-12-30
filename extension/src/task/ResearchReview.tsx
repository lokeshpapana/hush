import {useState,useRef,useEffect} from "react";
import {friendlyReviewEdition,managedPair} from "./managedConnection";
import {RESEARCH_SOURCES,researchLabels,validateResearchApproval,formatResearchEvidence,relevantEvidence,type ResearchSource,type ResearchApproval,type ResearchReceipt} from "./research";
export function ResearchReview({query,busy,onApprove,onCancel,onOpenSearch,initialSources}:{query:string;busy:boolean;initialSources?:ResearchSource[];onApprove:(approval:ResearchApproval)=>void;onCancel:()=>void;onOpenSearch?:(query:string)=>void}){
  const [sources,setSources]=useState<ResearchSource[]>(initialSources?[...initialSources]:[...RESEARCH_SOURCES]);
  const [code,setCode]=useState("");
  const [notice,setNotice]=useState("");
  const [edited,setEdited]=useState(query.length<=300?query:"");
  const requested=edited.trim();
  const requesting=useRef(false),generation=useRef(0);const [connecting,setConnecting]=useState(false);
  useEffect(()=>()=>{generation.current++;},[]);
  async function approve(){if(requesting.current||busy)return;requesting.current=true;const stamp=++generation.current;setConnecting(true);
    try{
      const a:ResearchApproval={query:requested,sources:[...sources],pairingCode:friendlyReviewEdition?await managedPair("action"):code.trim(),confirmed:true,publicOnly:true};
      if(stamp!==generation.current)return;validateResearchApproval(a);setCode("");setNotice("");onApprove(a);
    }catch(e){if(stamp===generation.current)setNotice(e instanceof Error?e.message:"Review public research scope.");}finally{if(stamp===generation.current){requesting.current=false;setConnecting(false);}}
  }
  return <section className="hush-task-card" aria-label="Public research approval">
    <h2>Review public research</h2>
    <p>Hush can retrieve limited public evidence from the selected sources. This is not a general web crawl or a complete literature review. arXiv excerpts are author-reported preprint claims, not independently verified findings. A query is sent to the selected services only after approval. No page text or saved profile is sent.</p>
    <label htmlFor="hush-research-query">Exact public query (up to 300 characters)</label>
    <textarea id="hush-research-query" rows={2} maxLength={600} value={edited} disabled={busy||connecting} onChange={e=>setEdited(e.target.value)}/>
    {RESEARCH_SOURCES.map(source=><label key={source}><input type="checkbox" checked={sources.includes(source)} disabled={busy||connecting} onChange={e=>setSources(old=>e.target.checked?[...old,source]:old.filter(s=>s!==source))}/> {researchLabels[source]}</label>)}
    {!friendlyReviewEdition&&<><label htmlFor="hush-research-pair">Temporary pairing code from the local research companion</label>
    <input id="hush-research-pair" type="password" autoComplete="off" spellCheck={false} value={code} maxLength={128} disabled={busy||connecting} onChange={e=>setCode(e.target.value)}/></>}
    <p>Use public topic words only. Do not include personal details, passwords, or confidential information. The fixed public endpoints need no model, provider key, or paid service.</p>
    <button className="hush-task-primary" disabled={busy||connecting||!requested||!sources.length||(!friendlyReviewEdition&&!code.trim())} onClick={()=>void approve()}>{busy?"Retrieving evidence…":"Approve public query and retrieve"}</button>
    {onOpenSearch&&<button disabled={busy||connecting||!requested} onClick={()=>onOpenSearch(requested)}>Review browser search instead</button>}
    <button disabled={busy} onClick={()=>{generation.current++;onCancel();}}>Cancel research</button>
    {notice&&<p role="alert">{notice}</p>}
  </section>;
}
export function ResearchResult({receipt,busy,onClose,onSave}:{receipt:ResearchReceipt;busy:boolean;onClose:()=>void;onSave:(text:string)=>void}){
  const relevant=relevantEvidence(receipt.query,receipt.sources);
  return <section className="hush-task-card" aria-label="Public research evidence">
    <h2>{receipt.status==="no_evidence"?"No evidence retrieved":receipt.status==="partial"?"Partial public evidence":"Public source retrieval finished"}</h2>
    <p>{receipt.query} · {receipt.requests} bounded requests · {receipt.sources.length} source records</p>
    <strong>Relevant retrieved excerpts (not a verified synthesis)</strong>
    {relevant.length?<ul>{relevant.map(s=><li key={s.id}>[{s.id}] {s.evidence}{s.kind==="preprint_abstract"?" (preprint abstract)":""}</li>)}</ul>:<p>No sufficiently relevant excerpt was found. Do not infer an answer solely from bibliographic metadata.</p>}
    {receipt.sources.map(s=><article key={s.id} className="hush-task-item"><strong>[{s.id}] {s.title}</strong><br/><a href={s.url} target="_blank" rel="noopener noreferrer">{researchLabels[s.source]} — source</a><p>{s.evidence}</p><small>{s.kind==="publication_metadata"?"Bibliographic metadata only; not proof of experimental outcome.":s.kind==="preprint_abstract"?"Preprint author claim from an abstract; not independently verified results.":"Public article extract; verify important claims."} {s.retrievedAt}</small></article>)}
    <strong>Limitations</strong>
    <ul>{receipt.limitations.map((x,i)=><li key={i}>{x}</li>)}</ul>
    <p>This evidence list is not a model-generated or independently verified deep-research conclusion.</p>
    <button disabled={busy} className="hush-task-primary" onClick={()=>onSave(formatResearchEvidence(receipt))}>Save evidence report</button>
    <button disabled={busy} onClick={onClose}>Close reply</button>
  </section>;
}
