import type { GuidePreview, GuideStep } from "./steps";
export type QueuePlan = {tabId:number;pageKey?:string;steps:GuideStep[];next:number};
type Reviewed = Extract<GuidePreview,{ok:true}>;
type Hooks = {
  stopped:()=>boolean;
  show:(plan:QueuePlan,review:Reviewed)=>void;
  beforeAction:()=>Promise<unknown>;
  execute:(plan:QueuePlan,review:Reviewed)=>Promise<void>;
  preview:(plan:QueuePlan)=>Promise<Reviewed>;
};
export async function runReviewedQueue(initial:QueuePlan, first:Reviewed,hooks:Hooks) {
  let current=initial;
  let review=first;
  let completed=0;
  while(current.next<current.steps.length) {
    if(hooks.stopped())return {completed,stopped:true};
    if(!current.pageKey || review.pageKey!==current.pageKey ||
      JSON.stringify(review.step)!==JSON.stringify(current.steps[current.next]))
      throw new Error("The approved page or exact step changed.");
    hooks.show(current,review);
    await hooks.beforeAction();
    if(hooks.stopped())return {completed,stopped:true};
    // Receipt verification is provided by the executor. Failure is never retried or skipped.
    await hooks.execute(current,review);
    completed++;
    if(hooks.stopped())return {completed,stopped:true};
    if(current.next+1===current.steps.length)return {completed,stopped:false};
    current={...current,next:current.next+1};
    review=await hooks.preview(current);
  }
  return {completed,stopped:false};
}
