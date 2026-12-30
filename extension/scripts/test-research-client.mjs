import assert from "node:assert/strict";
import {build} from "esbuild";
const b=await build({entryPoints:["src/task/research.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {runResearch,validateResearchApproval,parseResearchReceipt,formatResearchEvidence,trustedEvidenceUrl,relevantEvidence}=await import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));
const a={query:"Low latency audio",sources:["wikipedia","crossref"],pairingCode:"test-pa1ring_token-123",confirmed:true,publicOnly:true};
const cap={type:"hello",version:1,mode:"local",provider:"public-research",local:false,model:"no-model",ready:true,requiresConsent:true,requiresPairing:true,research:{sources:["wikipedia","crossref","arxiv"],maxQuery:300,maxResults:9,maxRequests:4,publicOnly:true,modelFree:true}};
const row={id:"S1",source:"wikipedia",title:"Synthetic article",url:"https://en.wikipedia.org/?curid=12345",evidence:"Fixture evidence only.",kind:"article_extract",retrievedAt:"2026-12-30T08:00:00Z"};
const response={ok:true,status:"partial",query:a.query,sources:[row],text:"[S1] Fixture evidence only.\nhttps://en.wikipedia.org/?curid=12345",limitations:["Crossref unavailable; no completeness claim."],requests:2};
let descriptor=cap,receipt=response,sent=[],onHandshake;
class FakeSocket{
 constructor(url){assert.equal(url,"ws://127.0.0.1:9138");setTimeout(()=>this.onopen?.(),0);}
 send(raw){const x=JSON.parse(raw);sent.push(x);if(x.type==="hello"){setTimeout(()=>{onHandshake?.();this.onmessage?.({data:JSON.stringify(descriptor)})},0);}else setTimeout(()=>this.onmessage?.({data:JSON.stringify(receipt)}),0);}
 close(){this.closed=true;}
}
globalThis.WebSocket=FakeSocket;
const scope=(controller=new AbortController())=>({signal:controller.signal,assertLive:()=>{if(controller.signal.aborted)throw Error("revoked");}});
assert.throws(()=>validateResearchApproval({...a,confirmed:false}),/Review/);
assert.throws(()=>validateResearchApproval({...a,query:"Find my password"}),/sensitive/);
assert.throws(()=>validateResearchApproval({...a,query:"a".repeat(301)}),/Review/);
assert.throws(()=>validateResearchApproval({...a,sources:["wikipedia","wikipedia"]}),/Review/);
assert.throws(()=>validateResearchApproval({...a,pairingCode:"foo"}),/pairing/);
assert.equal(sent.length,0);
const r=await runResearch(a,scope());
assert.equal(r.sources[0].evidence,row.evidence);
assert.deepEqual(sent,[{type:"hello",version:1},{type:"research",version:1,query:a.query,sources:a.sources,pairingCode:a.pairingCode,consent:{confirmed:true,query:a.query,sources:a.sources,publicOnly:true}}]);
assert.ok(formatResearchEvidence(r).includes("[S1] Synthetic article"));
sent=[];descriptor={...cap,research:undefined};
await assert.rejects(runResearch(a,scope()),/unavailable/);assert.deepEqual(sent,[{type:"hello",version:1}]);
sent=[];descriptor={...cap,research:{...cap.research,sources:["wikipedia"]}};
await assert.rejects(runResearch(a,scope()),/unavailable/);assert.deepEqual(sent,[{type:"hello",version:1}]);
descriptor=cap;sent=[];
await assert.rejects(runResearch(a,{...scope(),assertBeforeSend:async()=>{throw Error("Page changed before query");}}),/Page changed/);assert.deepEqual(sent,[{type:"hello",version:1}]);
sent=[];const c=new AbortController();onHandshake=()=>c.abort();
await assert.rejects(runResearch(a,scope(c)),/cancelled/);assert.deepEqual(sent,[{type:"hello",version:1}]);onHandshake=undefined;
for(const bad of [
 {...response,query:"Different query"},
 {...response,sources:[{...row,url:"https://127.0.0.1/admin"}]},
 {...response,sources:[{...row,url:"https://en.wikipedia.org/?curid=1&query=bad"}]},
 {...response,sources:[{...row,url:"https://en.wikipedia.org.evil.com/?curid=1"}]},
 {...response,sources:[{...row,source:"crossref",kind:"article_extract"}]},
 {...response,sources:[{...row,id:"S9"}]},
 {...response,sources:[row,row]},
 {...response,requests:5},
 {...response,status:"no_evidence"},
 {...response,sources:[]},
 {...response,sources:[{...row,evidence:"x".repeat(1001)}]},
 {...response,text:"Unverified fabricated claim [S1]"},
 {...response,sources:[{...row,evidence:"word ".repeat(26).trim()}]},
]){
 assert.throws(()=>parseResearchReceipt(bad,a),/receipt|evidence|Unverified/);
}
assert.equal(trustedEvidenceUrl("https://doi.org/10.1234/example","crossref"),true);
assert.equal(trustedEvidenceUrl("https://arxiv.org/abs/2401.01234v2","arxiv"),true);
assert.equal(trustedEvidenceUrl("https://arxiv.org/abs/cs/0612012","arxiv"),true);
assert.equal(trustedEvidenceUrl("https://arxiv.org/pdf/2401.01234","arxiv"),false);
assert.equal(trustedEvidenceUrl("https://user@doi.org/10.1234/example","crossref"),false);
assert.equal(trustedEvidenceUrl("https://doi.org/10.1234/example#trick","crossref"),false);
const none=parseResearchReceipt({ok:true,query:a.query,status:"no_evidence",sources:[],text:"No source evidence found. Cannot support a claim.",limitations:["No usable result"],requests:2},a);
assert.match(formatResearchEvidence(none),/No retrieved evidence/);
const first={...row,title:"Low latency audio",evidence:"Low latency audio processing."};
const metadata={...first,id:"S2",source:"crossref",kind:"publication_metadata"};
assert.deepEqual(relevantEvidence("Low latency audio",[metadata,first]),[first]);
assert.deepEqual(relevantEvidence("unrelated astronomy research",[first]),[]);
console.log("PASS research client: exact public consent and paired handshake, fixed source URLs, no model fallback, mismatched/oversized/duplicate/malformed receipts refused; revoked activation sends no query; bounded no-evidence and partial receipts.");
