/** A bounded, sequential job manager. No page, DOM, or browser APIs. */
export async function runJobs<T,R>(jobs:readonly T[], run:(job:T)=>Promise<R>, stopped:()=>boolean,
  onResult:(job:T,result:R)=>void):Promise<{completed:number;stopped:boolean}>{
  if(jobs.length<1||jobs.length>4)throw new Error("Queue accepts one to four reviewed jobs.");
  let completed=0;
  for(const job of jobs){
    if(stopped())return {completed,stopped:true};
    const result=await run(job); // fail closed: no next task if current request failed
    completed++;
    onResult(job,result);
    if(stopped())return {completed,stopped:true};
  }
  return {completed,stopped:false};
}
export function parseJobs(raw:string):string[]{
  const items=raw.split(/\r?\n/).map(t=>t.trim().replace(/^\d{1,2}[.)]\s*/,"")).filter(Boolean);
  if(!items.length||items.length>4||items.some(t=>Array.from(t).length>1000))throw new Error("Write one to four text tasks (up to 1,000 characters each).");
  if(items.some(t=>/\b(?:password|passcode|otp|captcha|verification code|api key|credit card|bank account|payment|purchase|submit|send|delete|approve|sign in|log in)\b|nvapi-|gsk_/i.test(t)))
    throw new Error("A task requires manual or sensitive handling. No queue was started.");
  return items;
}
