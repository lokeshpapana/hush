// Labelled deterministic fixtures; this is task routing/target/value accuracy, NOT LLM or live-site accuracy.
import assert from "node:assert/strict";
import {build} from "esbuild";
const b=await build({entryPoints:["src/task/planner.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {planTask,resolveAssignments}=await import("data:text/javascript;base64,"+Buffer.from(b.outputFiles[0].text).toString("base64"));
const fields=["Feedback","Subject","Notes","Notes","Reply to visitor","A=B","प्रतिक्रिया","கருத்து","***"].map((label,i)=>({id:String(i),label,blank:true,kind:"text"}));
const fixture={id:"fixture",title:"fixture",fields,tables:[],pageText:"",selectedText:""};
const cases=[
["Fill Feedback with Hello",{kind:"fill",mutations:[{fieldId:"0",value:"Hello"}]}],
["Set Subject to Week 2",{kind:"fill",mutations:[{fieldId:"1",value:"Week 2"}]}],
['Fill Feedback with "Useful"; set Subject to Demo',{kind:"fill",mutations:[{fieldId:"0",value:"Useful"},{fieldId:"1",value:"Demo"}]}],
['Fill "Reply to visitor" with Good morning',{kind:"fill",mutations:[{fieldId:"4",value:"Good morning"}]}],
['Set "A=B" to Equal',{kind:"fill",mutations:[{fieldId:"5",value:"Equal"}]}],
["Fill प्रतिक्रिया with नमस्ते",{kind:"fill",mutations:[{fieldId:"6",value:"नमस्ते"}]}],
["Fill கருத்து with வணக்கம்",{kind:"fill",mutations:[{fieldId:"7",value:"வணக்கம்"}]}],
["Export table",{kind:"table",choice:undefined}],
["Export table 2",{kind:"table",choice:2}],
["Save page text",{kind:"page_text"}],
["Undo",{kind:"control",name:"undo"}],
["Fill Notes with Ambiguous",{kind:"refusal"}],
["Fill Password with Test",{kind:"refusal"}],
["Fill !!! with Test",{kind:"refusal"}],
["Fill Feedback with One; set Feedback to Two",{kind:"refusal"}],
["Submit this form",{kind:"refusal"}],["Send this message",{kind:"refusal"}],
["Buy the item",{kind:"refusal"}],["Click the button",{kind:"refusal"}],
["Delete all data",{kind:"refusal"}],["Open this website https://example.invalid",{kind:"refusal"}],
["Do everything",{kind:"refusal"}],
];
let passed=0;
for (const [input,expected] of cases){
 const plan=planTask(input);
 let actual=plan;
 if(plan.kind==="fill"){const r=resolveAssignments(fixture,plan.assignments);actual=r.error?{kind:"refusal"}:{kind:"fill",mutations:r.mutations};}
 else if(plan.kind==="unknown")actual={kind:"refusal"};
 try{assert.deepEqual(actual,expected);passed++;}catch(e){console.error("FAIL",input,actual,expected);process.exitCode=1;}
}
console.log(`Labelled deterministic task accuracy: ${passed}/${cases.length} exact expected actions, targets, values or refusals. Synthetic fixture only.`);
