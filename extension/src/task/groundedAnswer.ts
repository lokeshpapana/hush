/** Fast model-free source extracts. No invented answers, arithmetic, browser mutation, or network.
 * A lexical match is relevant evidence, not independent verification of a claim.
 */
const STOP=new Set(["what","who","which","where","when","why","how","the","this","that","these","those","on","in","at","to","of","for","a","an","is","are","was","were","be","it","you","i","me","can","could","would","should","does","do","did","please","answer","question","current","page","policy","tell"]);
const tokenize=(text:string)=>text.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)??[];
const keywords=(text:string)=>[...new Set(tokenize(text).filter(w=>!STOP.has(w)))];
export type PageExcerpt={kind:"page_answer"|"page_summary";question:string;sourceLength:number;excerpts:string[];status:"evidence"|"no_evidence"};
/** Keep the exact original substring: trim only surrounding whitespace. Restrict to complete lines/sentences. */
export function extractSentences(source:string):string[]{
  const lines=source.split(/\r?\n/);
  const out:string[]=[];const seen=new Set<string>();
  for(const line of lines){
    for(const piece of line.split(/(?<=[.!?])\s+/u)){
      const value=piece.trim();
      if(!value||seen.has(value)||Array.from(value).length>900||tokenize(value).length<4)continue;
      // Skip question-only prompt lines and common form labels. A question is not answer evidence.
      if(/[?]$/.test(value)||/^(?:question|prompt)\s*[:#]/i.test(value))continue;
      seen.add(value);out.push(value);
      if(out.length>=120)return out;
    }
  }
  return out;
}
export function pageExcerpt(question:string,source:string,summary=false):PageExcerpt{
  const bounded=Array.from(source).slice(0,6000).join("");
  const candidateSource=Array.from(bounded).length>=6000&&!/[.!?\n]\s*$/.test(bounded)
    ?bounded.slice(0,Math.max(bounded.lastIndexOf("\n"),bounded.lastIndexOf(". "),bounded.lastIndexOf("? "),bounded.lastIndexOf("! "))+1)
    :bounded;
  const sentences=extractSentences(candidateSource);
  const terms=keywords(question);
  let excerpts:string[]=[];
  if(summary){
    // Source-order excerpts deliberately avoid inventing a summary or representing a truncated page as complete.
    excerpts=sentences.slice(0,3);
  }else if(terms.length){
    const scored=sentences.map((s,i)=>{
      const words=new Set(tokenize(s));
      const matched=terms.filter(t=>words.has(t)).length;
      return {s,i,matched};
    }).filter(x=>x.matched>=Math.min(2,terms.length)).sort((a,b)=>b.matched-a.matched||a.i-b.i);
    excerpts=scored.slice(0,3).sort((a,b)=>a.i-b.i).map(x=>x.s);
  }
  return {kind:summary?"page_summary":"page_answer",question,sourceLength:Array.from(bounded).length,excerpts,status:excerpts.length?"evidence":"no_evidence"};
}
export function formatPageExcerpt(r:PageExcerpt):string{
  return [r.kind==="page_summary"?"Local source extract (not a comprehensive summary)":"Relevant visible page excerpts (not an independently verified answer)",r.question,`Bounded source: ${r.sourceLength} code points`,"",...r.excerpts.map(s=>"- "+s),...(r.excerpts.length?[]:["No relevant source excerpt found. Do not infer an answer." ]),"","Important: these are exact snippets selected from the supplied visible text. Check the original page; omitted text can change meaning."].join("\n");
}
export function quickPageSummary(command:string){
  return /^(?:please\s+)?summari[sz]e\s+(?:this|the current|the)\s+(?:page|article|selected text)[.!]?$/i.test(command.trim());
}
