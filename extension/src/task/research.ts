/** Public-source retrieval only; the paired local companion owns the fixed search tools.
 * Never sends page content, credentials, provider tokens, or generated tool instructions.
 */
export type ResearchSource = "wikipedia" | "crossref" | "arxiv";
export const RESEARCH_SOURCES: readonly ResearchSource[] = ["wikipedia","crossref","arxiv"];
export type ResearchStatus = "complete" | "partial" | "no_evidence";
export type Evidence = { id:string; source:ResearchSource; title:string; url:string; evidence:string;
  kind:"article_extract"|"publication_metadata"|"preprint_abstract"; retrievedAt:string };
export type ResearchReceipt = {status:ResearchStatus;query:string;sources:Evidence[];text:string;limitations:string[];requests:number};
export type ResearchApproval = {query:string;sources:ResearchSource[];pairingCode:string;confirmed:true;publicOnly:true};
type Scope = {assertLive:()=>void; signal:AbortSignal;assertBeforeSend?:()=>Promise<void>};
const ADDRESS="ws://127.0.0.1:9138";
const MAX_MESSAGE_BYTES=64*1024;
function plain(value:unknown,max:number,allowEmpty=false):value is string {
  return typeof value==="string"&&Array.from(value).length<=max&&(allowEmpty||!!value.trim())&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
}
function object(value:unknown):Record<string,unknown>|null {
  return typeof value==="object"&&value!==null&&!Array.isArray(value)?value as Record<string,unknown>:null;
}
function selected(value:unknown):value is ResearchSource[]{
  return Array.isArray(value)&&value.length>=1&&value.length<=3&&new Set(value).size===value.length&&value.every(s=>RESEARCH_SOURCES.includes(s));
}
export function validateResearchApproval(a:ResearchApproval):void {
  if(!a||a.confirmed!==true||a.publicOnly!==true||!plain(a.query,300)||a.query!==a.query.trim()||/[\u0000-\u001f\u007f-\u009f]/.test(a.query)||!selected(a.sources))throw Error("Review the exact public search query and at least one source.");
  if(!/^[A-Za-z0-9_-]{16,128}$/.test(a.pairingCode))throw Error("Enter the current local companion pairing code.");
  if(/(?:https?:\/\/|\bwww\.|\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b|(?:\d[ -]?){13,})/i.test(a.query)||/\b(?:passwords?|passcodes?|otp|captcha|verification code|api[-_ ]?key|access token|private key|credit card|bank account|cvv)\b|\bnvapi-|\bgsk_/i.test(a.query))throw Error("Potentially sensitive query. No public request sent.");
}
export function trustedEvidenceUrl(raw:unknown,source:ResearchSource):raw is string {
  if(!plain(raw,600))return false;
  try{
    const u=new URL(raw);
    if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash)return false;
    if(source==="wikipedia")return /^https:\/\/en\.wikipedia\.org\/\?curid=\d{1,12}$/.test(raw);
    if(source==="arxiv")return /^https:\/\/arxiv\.org\/abs\/(?:\d{4}\.\d{4,5}|[a-z][a-z0-9-]*(?:\.[A-Z]{2})?\/\d{7})(?:v[1-9]\d{0,2})?$/i.test(raw)&&u.hostname==="arxiv.org"&&!u.search;
    if(u.hostname!=="doi.org"||u.search||!raw.startsWith("https://doi.org/"))return false;
    const doi=decodeURIComponent(raw.slice("https://doi.org/".length));
    return /^10\.\d{4,9}\/[-._;()/+:a-zA-Z0-9]{1,180}$/.test(doi)&&!doi.split("/").some(k=>k==="."||k==="..");
  }catch{return false;}
}
export function parseResearchCapability(raw:unknown):ResearchSource[]{
  const d=object(raw),cap=object(d?.research);
  if(!d||d.type!=="hello"||d.version!==1||d.ready!==true||d.requiresConsent!==true||d.requiresPairing!==true||!cap||
    !selected(cap.sources)||cap.maxQuery!==300||cap.maxResults!==9||cap.maxRequests!==4||cap.publicOnly!==true||cap.modelFree!==true)throw Error("Paired public research companion unavailable. No query sent.");
  return cap.sources;
}
export function parseResearchReceipt(raw:unknown,a:Pick<ResearchApproval,"query"|"sources">):ResearchReceipt {
  const data=object(raw);
  if(!data||data.ok!==true||data.query!==a.query||!(["complete","partial","no_evidence"] as unknown[]).includes(data.status)||
    !Array.isArray(data.sources)||data.sources.length>9||!Array.isArray(data.limitations)||data.limitations.length>8||
    !data.limitations.every(t=>plain(t,1000))||!plain(data.text,12000,true)||!Number.isInteger(data.requests)||Number(data.requests)<0||Number(data.requests)>4)
    throw Error("Research companion returned an invalid receipt; no result used.");
  const seen=new Set<string>(),urls=new Set<string>();const counts:Partial<Record<ResearchSource,number>>={};const out:Evidence[]=[];
  for(const value of data.sources){
    const s=object(value);
    if(!s||!plain(s.id,8)||s.id!==`S${out.length+1}`||seen.has(s.id)||!a.sources.includes(s.source as ResearchSource)||
      !plain(s.title,200)||!plain(s.evidence,s.source==="crossref"?350:1000)||!trustedEvidenceUrl(s.url,s.source as ResearchSource)||
      urls.has(s.url)||!plain(s.retrievedAt,80)||!/^\d{4}-\d{2}-\d{2}T/.test(s.retrievedAt)||!Number.isFinite(Date.parse(s.retrievedAt))||
      (s.source==="wikipedia"?s.kind!=="article_extract":s.source==="arxiv"?s.kind!=="preprint_abstract":s.kind!=="publication_metadata"))
      throw Error("Research evidence has an unrecognized or unapproved source; no result used.");
    const type=s.source as ResearchSource;
    counts[type]=(counts[type]??0)+1;
    if(counts[type]!>3||(type!=="crossref"&&s.evidence.trim().split(/\s+/u).length>25))throw Error("Research evidence exceeds the reviewed source budget.");
    seen.add(s.id);urls.add(s.url);
    out.push({id:s.id,source:s.source as ResearchSource,title:s.title,url:s.url,evidence:s.evidence,kind:s.kind as Evidence["kind"],retrievedAt:s.retrievedAt});
  }
  const status=data.status as ResearchStatus;
  if((status==="no_evidence")!==(!out.length)||out.length&&Number(data.requests)===0)throw Error("Inconsistent research receipt; no result used.");
  const exactText=out.length?out.map(s=>`[${s.id}] ${s.evidence}\n${s.url}`).join("\n\n"):"No source evidence found. Cannot support a claim.";
  if(data.text!==exactText)throw Error("Unverified research text; no result used.");
  // The UI renders verified source records, not arbitrary freeform model claims.
  return {status,query:a.query,sources:out,text:data.text as string,limitations:data.limitations as string[],requests:Number(data.requests)};
}
export function runResearch(approval:ResearchApproval,scope:Scope):Promise<ResearchReceipt>{
  validateResearchApproval(approval);scope.assertLive();if(scope.signal.aborted)throw Error("Research cancelled.");
  // Snapshot the reviewed scope, and never fall back to generation or another host.
  const a={query:approval.query,sources:[...approval.sources],pairingCode:approval.pairingCode,confirmed:true as const,publicOnly:true as const};
  return new Promise((resolve,reject)=>{
    const ws=new WebSocket(ADDRESS);let closed=false,sent=false,checking=false;
    let timer:ReturnType<typeof setTimeout>;
    const finish=(error?:Error,result?:ResearchReceipt)=>{
      if(closed)return;closed=true;clearTimeout(timer);scope.signal.removeEventListener("abort",abort);
      ws.onmessage=null;ws.onerror=null;ws.onclose=null;ws.onopen=null;try{ws.close();}catch{/* already closed */}
      if(result)resolve(result);else reject(error??Error("Research stopped; no result confirmed."));
    };
    const abort=()=>finish(Error(sent?"Research cancelled after query send; no result retained.":"Research cancelled before query send."));
    scope.signal.addEventListener("abort",abort,{once:true});
    timer=setTimeout(()=>finish(Error("Research timed out; no result confirmed.")),45000);
    if(scope.signal.aborted){abort();return;}
    ws.onopen=()=>{try{scope.assertLive();ws.send(JSON.stringify({type:"hello",version:1}));}catch{finish(Error("Research activation ended."));}};
    ws.onerror=()=>finish(Error("Local public research companion unavailable; no result confirmed."));
    ws.onclose=()=>finish(Error("Research companion disconnected; no result confirmed."));
    ws.onmessage=async e=>{
      if(closed)return;
      try{
        scope.assertLive();
        if(typeof e.data!=="string"||new TextEncoder().encode(e.data).length>MAX_MESSAGE_BYTES)throw Error("Research receipt too large.");
        const raw=JSON.parse(e.data);
        if(!sent){
          if(checking)throw Error("Unexpected research response before approval.");
          checking=true;
          const capabilities=parseResearchCapability(raw);
          if(!a.sources.every(s=>capabilities.includes(s)))throw Error("Reviewed sources are unavailable. No query sent.");
          if(scope.assertBeforeSend)await scope.assertBeforeSend();
          if(closed||scope.signal.aborted)return;
          scope.assertLive();
          sent=true;ws.send(JSON.stringify({type:"research",version:1,query:a.query,sources:a.sources,pairingCode:a.pairingCode,consent:{confirmed:true,query:a.query,sources:a.sources,publicOnly:true}}));
          return;
        }
        if(raw?.ok===false)throw Error("Public research failed or approval was rejected. No source result confirmed.");
        finish(undefined,parseResearchReceipt(raw,a));
      }catch(e){finish(e instanceof Error?e:Error("Invalid research receipt."));}
    };
  });
}
export const researchLabels:Record<ResearchSource,string>={wikipedia:"Wikipedia (English public article extract)",crossref:"Crossref (publication metadata/DOI)",arxiv:"arXiv (preprint abstract excerpt)"};
export function formatResearchEvidence(r:ResearchReceipt):string{
  const lines=[`Public-source evidence — ${r.query}`,`Status: ${r.status}; ${r.requests} bounded requests`,"",...r.sources.flatMap(s=>[`[${s.id}] ${s.title}`,s.url,`Retrieved: ${s.retrievedAt} (${s.kind})`,s.evidence,""]),"Limitations:",...r.limitations.map(x=>"- "+x)];
  if(!r.sources.length)lines.push("No retrieved evidence. Do not treat this as an answer.");
  return lines.join("\n");
}

/** Model-free answer selection: only exact received evidence may be shown as a relevant excerpt.
 * Metadata and preprint claims are never upgraded to verified conclusions.
 */
export function relevantEvidence(query:string,sources:Evidence[]):Evidence[]{
  const stop=new Set(["research","search","compare","investigate","verify","latest","give","summary","what","which","where","when","how","why","about","the","for","with","and","from","these","those","this","that","into","using","please","me","can","could","would","are","is","of","to","in","on","a","an","web","sources","evidence","plan","answer","report","results"]);
  const terms=[...new Set(query.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)??[])].filter(w=>!stop.has(w));
  if(!terms.length)return [];
  const tokens=(v:string)=>new Set(v.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)??[]);
  return sources.filter(s=>s.kind!=="publication_metadata").map((s,i)=>{
    const title=tokens(s.title),body=tokens(s.evidence);
    const matches=terms.filter(t=>title.has(t)||body.has(t)).length;
    const weight=terms.reduce((n,t)=>n+(title.has(t)?2:0)+(body.has(t)?1:0),0);
    return {s,i,matches,weight};
  }).filter(r=>r.matches>=Math.min(2,terms.length)).sort((a,b)=>b.weight-a.weight||a.i-b.i).slice(0,3).map(r=>r.s);
}
