// Exact cross-language contract: real Python research adapter + mocked public sources -> production TS receipt verifier.
// Requires the lightweight sidecar test dependencies; no remote calls.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
const fixture=JSON.parse(execFileSync(process.env.PYTHON||"python",["-B","-c",`
import asyncio,json
from research import ResearchService,CAPABILITY
from test_research import payload,ArxivFixtures
async def main():
    p=payload(['wikipedia','crossref','arxiv'])
    r=await ResearchService(ArxivFixtures()).run(p)
    print(json.dumps({'approval':{'query':p['query'],'sources':p['sources']},'receipt':r,'capability':CAPABILITY}))
asyncio.run(main())
`],{cwd:fileURLToPath(new URL("../../sidecar",import.meta.url)),encoding:"utf8",timeout:20000}));
const b=await build({entryPoints:["src/task/research.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {parseResearchCapability,parseResearchReceipt,formatResearchEvidence}=await import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));
assert.deepEqual(parseResearchCapability({type:"hello",version:1,ready:true,requiresConsent:true,requiresPairing:true,research:fixture.capability}),fixture.approval.sources);
let r=parseResearchReceipt(fixture.receipt,fixture.approval);
assert.equal(r.requests,4);assert.equal(r.status,"complete");assert.equal(r.sources.length,5);
assert.equal(r.sources.filter(s=>s.kind==="preprint_abstract").length,2);
assert.ok(formatResearchEvidence(r).includes("https://arxiv.org/abs/2401.00001v2"));
assert.throws(()=>parseResearchReceipt({...fixture.receipt,text:fixture.receipt.text+"\nunsupported claim"},fixture.approval));
console.log("PASS exact backend→frontend evidence contract, 3 sources and 5 fixture records; fake conclusion rejected.");
