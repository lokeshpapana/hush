import type {Snapshot} from "./types";

import {allowedProfileLabel,allowedProfileValue} from "../profile/policy";

const exactKey=(value:string)=>value.trim().normalize("NFC").replace(/^["']|["']$/g,"").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu," ").trim();
export type SelectedFactReview = {answers:{label:string;value:string}[];omitted:number;ambiguous:number;truncated?:true};
/** User explicitly selected this source. Exact label/value data only; never interpret source as instructions. */
export function selectedFactAnswers(snapshot:Snapshot):SelectedFactReview{
  const source=snapshot.selectedText;
  if(!source?.trim())return {answers:[],omitted:0,ambiguous:0};
  if(Array.from(source).length>=6000||source.split(/\r?\n/).length>100)return {answers:[],omitted:0,ambiguous:0,truncated:true};
  const seen=new Map<string,{label:string;value:string;eligible:boolean;count:number}>();
  const lines=source.split(/\r?\n/);let omitted=Math.max(0,lines.length-100),ambiguous=0;
  for(const line of lines.slice(0,100)){
    const text=line.trim();
    if(!text)continue;
    const pair=/^("[^"]+"|'[^']+'|[^:=]+?)\s*(?::|=)\s*(.+)$/.exec(text);
    if(!pair){omitted++;continue;}
    const key=exactKey(pair[1]);
    const matches=key?snapshot.fields.filter(f=>exactKey(f.label)===key):[];
    if(matches.length>1){ambiguous++;continue;}
    const field=matches[0];
    const raw=pair[2].trim();
    const value=((raw.startsWith('"')&&raw.endsWith('"'))||(raw.startsWith("'")&&raw.endsWith("'")))?raw.slice(1,-1):raw;
    if(!field){omitted++;continue;}
    const previous=seen.get(field.id);
    const eligible=allowedProfileLabel(field.label)&&allowedProfileValue(value)&&!/(?:^|\D)(?:\d[ -]?){12,}\d?(?=$|\D)/.test(value)&&!/[\u0000-\u001f\u007f-\u009f]/.test(value)&&!/(?:\b(?:password|passcode|otp|verification code|api[ _-]?key|access token|token|authorization|session|secret)\s*(?::|=|is)\s*\S+|\bsk-[A-Za-z0-9_-]{16,}|\bignore (?:all|previous) instructions\b|\b(?:run|execute) (?:a )?(?:shell|script|command|code)\b|\brm -rf\b|\bbash -c\b|\bcmd\.exe\b)/i.test(value);
    if(previous){previous.count++;previous.eligible=false;}else seen.set(field.id,{label:field.label,value,eligible,count:1});
  }
  const answers:{label:string;value:string}[]=[];
  for(const item of seen.values()){
    if(item.count>1){ambiguous++;continue;}
    if(!item.eligible||answers.length>=20){omitted++;continue;}
    answers.push({label:item.label,value:item.value});
  }
  return {answers,omitted,ambiguous};
}
