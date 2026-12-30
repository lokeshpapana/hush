import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";
import {build} from "esbuild";
const b=await build({stdin:{contents:"export * from './src/task/planner'; export * from './src/guide/steps';",resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"node",format:"esm"});
const {planTask,resolveAssignments,parseSteps,validateStep}=await import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));
let networkCalls=0;
globalThis.fetch=()=>{networkCalls++;throw Error("Unexpected network call");};
globalThis.WebSocket=class{constructor(){networkCalls++;throw Error("Unexpected model connection");}};
const fixture={id:"fixture",title:"Synthetic task page",fields:[{id:"subject",label:"Subject",kind:"text",blank:true},{id:"feedback",label:"Feedback",kind:"textarea",blank:true}],tables:[{id:"table",label:"Table 1",rows:4,columns:3,truncated:false}],pageText:"Synthetic",selectedText:""};
const operations={
 fill:()=>{const p=planTask("Fill Subject with Review notes, A; Fill Feedback with Good result.");assert.equal(p.kind,"fill");assert.deepEqual(resolveAssignments(fixture,p.assignments).mutations,[{fieldId:"subject",value:"Review notes, A"},{fieldId:"feedback",value:"Good result."}]);},
 scroll:()=>{const p=parseSteps("Scroll down one screen");assert.equal(p.error,undefined);assert.deepEqual(p.steps,[{kind:"scroll",direction:"down"}]);},
 export:()=>{const p=planTask("Export table 1");assert.deepEqual(p,{kind:"table",choice:1});},
 guide:()=>{const p=parseSteps('1. Scroll down\n2. Point to "Feedback"\n3. Fill "Feedback" with "Review"');assert.equal(p.error,undefined);assert.equal(p.steps.length,3);assert(p.steps.every(validateStep));},
};
for(let i=0;i<50;i++)for(const fn of Object.values(operations))fn();
const results={};
for(const [name,fn] of Object.entries(operations)){
 const samples=[];
 for(let i=0;i<200;i++){const t=performance.now();fn();samples.push((performance.now()-t)*1000);}
 samples.sort((a,b)=>a-b);
 results[name]={iterations:samples.length,median_us:Number(samples[99].toFixed(3)),p95_us:Number(samples[189].toFixed(3))};
}
assert.equal(networkCalls,0);
console.log(JSON.stringify({scope:"Synthetic in-process deterministic parser/field resolution, not browser UI latency",results,networkCalls},null,2));
