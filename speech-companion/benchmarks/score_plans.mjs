import {readFileSync} from "node:fs";
import {build} from "../../extension/node_modules/esbuild/lib/main.js";
import {fileURLToPath} from "node:url";
const ext=fileURLToPath(new URL("../../extension/",import.meta.url));
const bundled=await build({stdin:{contents:"export { planTask } from './src/task/planner';",resolveDir:ext,loader:"ts"},bundle:true,write:false,platform:"node",format:"esm"});
const {planTask}=await import("data:text/javascript;base64,"+Buffer.from(bundled.outputFiles[0].text).toString("base64"));
const norm=x=>x.toLowerCase().replace(/[^a-z0-9 ]/g,"").trim().replace(/\s+/g," ");
const stripWake=spoken=>/^(?:hey[\s,]+)?hush[\s.,:;!?—–-]+(\p{L}.*)$/isu.exec(spoken.trim())?.[1]?.trim()
  .replace(/^(fill|set|extract|export|save|download|summari[sz]e|explain|draft|compose|write|prepare|answer)[,.:]\s*(?=[\p{L}\p{N}"'])/iu,"$1 ");
function score(ref,text,row){
 const refCmd=stripWake(ref),cmd=stripWake(text);
 const expected=row.tier!=="negative";
 const p=cmd?planTask(cmd):null;
 // Use intended spoken semantics for unsupported/multifield/table number;
 // the baseline planner cannot express all of these, so don't claim correctness
 // just because two equally wrong plans match.
 let ep=expected&&refCmd?planTask(refCmd):null;
 if(refCmd?.toLowerCase()==="export table two")ep={kind:"table",choice:2};
 if(refCmd?.toLowerCase()==="fill reply to customer with hello world")ep={kind:"fill",assignments:[{label:"Reply to customer",value:"hello world"}]};
 if(refCmd?.toLowerCase()==="save a draft about the meeting")ep={kind:"model",mode:"draft_text",saveRequested:true,instruction:"draft about the meeting"};
 if(refCmd?.toLowerCase()==="fill feedback with a good design then set subject to notes")ep={kind:"fill",assignments:[{label:"Feedback",value:"a good design"},{label:"Subject",value:"Notes"}]};
 const rightKind=Boolean(p&&ep&&p.kind===ep.kind);
 let planExact=false,strictFieldValue=null,fieldTarget=null;
 if(rightKind){
  if(p.kind==="fill"){
   fieldTarget=p.assignments.length===ep.assignments.length&&p.assignments.every((a,i)=>norm(a.label)===norm(ep.assignments[i].label));
   strictFieldValue=fieldTarget&&p.assignments.every((a,i)=>a.value===ep.assignments[i].value);
   planExact=fieldTarget&&p.assignments.every((a,i)=>norm(a.value)===norm(ep.assignments[i].value));
  }else if(p.kind==="table")planExact=p.choice===ep.choice;
  else if(p.kind==="control")planExact=p.name===ep.name;
  else if(p.kind==="model")planExact=p.mode===ep.mode&&p.saveRequested===ep.saveRequested&&norm(p.instruction)===norm(ep.instruction);
  else if(p.kind==="page_text")planExact=true;
  else if(ep.kind==="unknown")planExact=p.kind==="unknown";
 }
 return{...row,wake_actual:!!cmd,plan_expected:ep,plan_actual:p,kind_match:rightKind,plan_exact:planExact,field_target:fieldTarget,strict_field_value:strictFieldValue,false_wake:!expected&&!!cmd,unsupported_refused:row.tier==="unsupported"&&(!p||p.kind==="unknown")};
}
for(const path of process.argv.slice(2)){
 const raw=readFileSync(path,"utf-8").trim().split("\n").filter(Boolean).map(JSON.parse);
 const rows=raw.map(r=>score(r.reference,r.text,r));
 const good=rows.filter(r=>["tier1","tier2"].includes(r.tier)), rt=rows.filter(r=>r.tier==="negative"), fields=good.filter(r=>r.plan_expected?.kind==="fill");
 const lat=rows.map(r=>r.seconds).sort((a,b)=>a-b);
 const median=a=>(a[Math.floor((a.length-1)/2)]+a[Math.ceil((a.length-1)/2)])/2;
 const med=median(lat),p95=lat[Math.ceil(lat.length*.95)-1];
 const rtf=rows.map(r=>r.seconds/r.audio_seconds).sort((a,b)=>a-b);
 console.log(JSON.stringify({path,size:rows.length,clean_size:good.length,clean_exact:good.filter(r=>r.exact).length,clean_wake:good.filter(r=>r.wake_actual).length,clean_plan_exact:good.filter(r=>r.plan_exact).length,clean_kind_match:good.filter(r=>r.kind_match).length,field_count:fields.length,field_target_exact:fields.filter(r=>r.field_target).length,field_strict_value:fields.filter(r=>r.strict_field_value).length,false_wakes:rt.filter(r=>r.false_wake).length,negative_count:rt.length,unsupported_total:rows.filter(r=>r.tier==="unsupported").length,unsupported_refused:rows.filter(r=>r.unsupported_refused).length,noise_count:rows.filter(r=>r.noise&&r.tier!=="negative").length,noise_exact:rows.filter(r=>r.noise&&r.tier!=="negative"&&r.exact).length,word_error:rows.reduce((x,r)=>x+r.word_errors,0)/rows.reduce((x,r)=>x+r.word_count,0),median:med,p95,rtf_med:median(rtf),rss_mib:Math.max(...rows.map(r=>r.rss_mib))}));
 for(const r of rows.filter(r=>r.wake_actual))console.log(r.id,JSON.stringify({text:r.text,plan:r.plan_actual,field_target:r.field_target,field_strict_value:r.strict_field_value,plan_exact:r.plan_exact}));
}
