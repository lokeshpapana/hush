import {ordinaryPanelUrl} from "./target";
declare const __HUSH_TOPBAR_DEV__:boolean;
// Review-only protocol. Web content can observe the indicator and request cancellation,
// never start listening, authorize a provider, access keys, read data or perform tasks.
export const TOPBAR_CONTROL_PATH="src/topbar.control/index.html";
export const TOPBAR_PORT="hush-topbar-control:";
export const TOPBAR_HEARTBEAT_MS=5000;
export type OverlayMic="off"|"connecting"|"listening"|"finishing";
export type OverlayTask="idle"|"working"|"check"|"review"|"ready"|"needs_attention";
export type OverlayStatus={mic:OverlayMic;task:OverlayTask;silent:boolean;paused?:boolean};
export type OverlayAction="stop"|"silent"|"focus"|"settings"|"close";
export function reviewUrl(raw:unknown):raw is string{
  try{const u=new URL(String(raw));return u.protocol==="http:"&&u.hostname==="127.0.0.1"&&u.port==="8877"&&!u.username&&!u.password;}catch{return false;}
}
// Build-time only. The localhost review artifact can never opt into ordinary sites at runtime.
export const topbarDev=typeof __HUSH_TOPBAR_DEV__!=="undefined"&&__HUSH_TOPBAR_DEV__;
export function topbarUrl(raw:unknown):raw is string{return topbarDev?ordinaryPanelUrl(raw):reviewUrl(raw);}
export function cleanStatus(raw:unknown):OverlayStatus|null{
  if(!raw||typeof raw!=="object")return null;
  const s=raw as OverlayStatus;
  if(!["off","connecting","listening","finishing"].includes(s.mic)||!["idle","working","check","review","ready","needs_attention"].includes(s.task)||typeof s.silent!=="boolean")return null;
  // Paused is reserved to the trusted worker, never accepted from status payloads.
  return {mic:s.silent?"off":s.mic,task:s.task,silent:s.silent};
}
export function allowedAction(raw:unknown):raw is OverlayAction{
  return typeof raw==="string"&&["stop","silent","focus","settings","close"].includes(raw);
}
export function allowedFocus(targetWindow:number,controlWindow:number|undefined,focused:number){
  return focused===targetWindow||focused===controlWindow;
}

export function usableControlWindow(win:{type?:string;state?:string}|undefined){
  return !!win&&win.type==="popup"&&win.state!=="minimized";
}

// Chromium can emit WINDOW_ID_NONE briefly during a genuine transfer between its windows.
// Only that sentinel gets a bounded grace; an explicit unrelated window is immediate.
export const FOCUS_SETTLE_MS=220;
export const FOCUS_VERIFY_TIMEOUT_MS=70;
export class TopbarFocusSettler {
  private timer?:ReturnType<typeof setTimeout>;
  private generation=0;
  private pending=false;
  constructor(private readonly allowed:(id:number)=>boolean,
    private readonly lastFocused:()=>Promise<{id?:number;focused?:boolean}>,
    private readonly lost:()=>void,private readonly delay=FOCUS_SETTLE_MS){}
  cancel(){this.generation++;this.pending=false;clearTimeout(this.timer);}
  changed(id:number){
    if(id===-1&&this.pending)return; // repeated NONE cannot extend the original safety deadline
    this.cancel();
    if(id!==-1){if(!this.allowed(id))this.lost();return;}
    const stamp=this.generation;this.pending=true;
    this.timer=setTimeout(()=>{void this.verify(stamp);},this.delay);
  }
  private async verify(stamp:number){
    let timeout:ReturnType<typeof setTimeout>|undefined;
    try{
      const w=await Promise.race([this.lastFocused(),new Promise<undefined>(resolve=>{timeout=setTimeout(()=>resolve(undefined),FOCUS_VERIFY_TIMEOUT_MS);})]);
      if(stamp!==this.generation)return;
      if(w?.focused!==true||typeof w.id!=="number"||!this.allowed(w.id))this.lost();
    }catch{if(stamp===this.generation)this.lost();}
    finally{clearTimeout(timeout);if(stamp===this.generation)this.pending=false;}
  }
}
