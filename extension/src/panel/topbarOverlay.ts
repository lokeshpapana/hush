// Serialized into Chromium's isolated world on the exact authorized fixture document.
// No iframe, no page-exposed extension UI, no postMessage, no audio/clipboard/task permission.
export function mountTopbar(token:string,textOnly=false) {
  const g=globalThis as any;
  g.__hushTopbar?.remove?.();
  const host=document.createElement("div");
  host.style.cssText="all:initial!important;position:fixed!important;top:8px!important;left:50%!important;transform:translateX(-50%)!important;width:min(356px,calc(100vw - 16px))!important;height:34px!important;z-index:2147483647!important;display:block!important;pointer-events:auto!important";
  const shadow=host.attachShadow({mode:"closed"}),style=document.createElement("style");
  style.textContent=`
    *{box-sizing:border-box}.bar{height:34px;display:flex;align-items:center;gap:5px;padding:3px 7px;border-radius:12px;
      background:rgba(25,35,35,.88);color:#f2f8f6;border:1px solid rgba(222,247,239,.38);
      box-shadow:0 4px 16px #14252e44;font:600 11px/1.2 system-ui,sans-serif;backdrop-filter:blur(12px)}
    strong{font-size:16px;color:#aee7d5;letter-spacing:-1px;padding:0 2px}.status{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    button{font:inherit;color:#f2f8f6;border:1px solid #d7eeea37;background:#ffffff0b;padding:4px 7px;border-radius:7px;cursor:pointer;white-space:nowrap}
    button:hover,button:focus-visible{background:#ffffff22;outline:1px solid #c4eee1}button:disabled{opacity:.65;cursor:default}
    .dot{width:7px;height:7px;border-radius:50%;background:#85948d;flex:none}
    .live .dot{background:#7ff1b8}.waiting .dot{background:#f0c67a}
    @media(prefers-reduced-transparency:reduce){.bar{background:#192323;backdrop-filter:none}}
    @media(forced-colors:active){.bar{background:Canvas;color:CanvasText;border:1px solid CanvasText}button{color:ButtonText;background:Canvas;border:1px solid ButtonText}}
  `;
  const bar=document.createElement("div");bar.className="bar";bar.setAttribute("role","group");bar.setAttribute("aria-label","Hush status and safe controls");
  const brand=document.createElement("strong");brand.textContent="h.";
  const dot=document.createElement("span");dot.className="dot";dot.setAttribute("aria-hidden","true");
  const status=document.createElement("span");status.className="status";status.setAttribute("role","status");
  const listen=document.createElement("button"),silent=document.createElement("button"),settings=document.createElement("button"),close=document.createElement("button");
  const send=(action:string)=>{void chrome.runtime.sendMessage({type:"HUSH_TOPBAR_SAFE_ACTION",token,action}).catch(()=>{});};
  let mic="off",leaseAt=Date.now(),lastRevision=-1,paused=false,channelExpired=false;
  const bind=(button:HTMLButtonElement,action:()=>string)=>{button.type="button";button.addEventListener("click",e=>{
    e.stopPropagation();e.preventDefault();if(!e.isTrusted)return;send(action());
  });};
  bind(listen,()=>mic==="off"?"focus":"stop");bind(silent,()=>"silent");bind(settings,()=>"settings");bind(close,()=>"close");
  settings.textContent="⚙";settings.setAttribute("aria-label","Open trusted Hush settings");close.textContent="×";close.setAttribute("aria-label","Close Hush and stop listening");
  if(textOnly){close.setAttribute("aria-label","Cancel and close Hush");bar.append(brand,dot,status,listen,close);}else bar.append(brand,dot,status,listen,silent,settings,close);shadow.append(style,bar);
  const update=(s:{mic:string;task:string;silent:boolean;paused?:boolean},revision:number)=>{
    if(revision<=lastRevision)return;lastRevision=revision;leaseAt=Date.now();paused=s.paused===true;channelExpired=false;mic=paused?"off":s.mic;bar.className="bar"+(mic==="listening"?" live":mic==="connecting"||mic==="finishing"?" waiting":"");
    const task=s.task==="working"?"Working":s.task==="review"?"Review":s.task==="ready"?"Reply ready":s.task==="needs_attention"?"Check Hush":s.task==="check"?"Check Hush":"";
    const voice=s.silent?"Silent":mic==="listening"?"Listening":mic==="connecting"?"Connecting":mic==="finishing"?"Stopping":"Mic off";
    status.textContent=paused?"Paused · mic off":task?voice+" · "+task:voice;
    status.title="Review actions in the separate trusted Hush window.";
    listen.textContent=paused?"Open":mic==="off"?"Listen":"Stop";listen.setAttribute("aria-label",paused?"Open paused trusted controls; toolbar click required to reactivate":mic==="off"?"Open trusted controls to start listening":"Stop microphone");
    listen.disabled=false;settings.disabled=false;silent.textContent=s.silent?"Silent on":"Silent";silent.disabled=s.silent||paused;
    if(textOnly){status.textContent=paused?"Paused · use toolbar":task||"Ready";bar.className="bar"+(s.task==="working"?" waiting":"");listen.textContent="Type";listen.setAttribute("aria-label","Open Hush text controls");}
  };
  let obs:MutationObserver|undefined,leaseTimer:ReturnType<typeof setInterval>|undefined;
  const remove=()=>{obs?.disconnect();clearInterval(leaseTimer);document.removeEventListener("visibilitychange",onPageVisibility);window.removeEventListener("pagehide",onPageHidden);host.remove();if(g.__hushTopbar?.token===token)delete g.__hushTopbar;};
  const onPageHidden=()=>{remove();send("close");};
  // Do not confuse the trusted control gaining focus with target-page navigation.
  // While a live worker exists, exact tab/window events own revocation. A disconnected
  // passive bar can clear itself on hidden without falsely keeping a live indicator.
  const onPageVisibility=()=>{if(paused&&channelExpired&&document.visibilityState!=="visible")onPageHidden();};
  // Close locally as well even if the worker disappeared while the bar was paused.
  close.addEventListener("click",e=>{if(e.isTrusted)remove();});
  document.addEventListener("visibilitychange",onPageVisibility);window.addEventListener("pagehide",onPageHidden);
  g.__hushTopbar={token,host,update,remove};update({mic:"off",task:"idle",silent:false},0);document.documentElement.append(host);
  // Removal by the page can only close the session; it cannot authorize anything.
  obs=new MutationObserver(()=>{if(!host.isConnected){obs?.disconnect();send("close");}});
  obs.observe(document.documentElement,{childList:true});
  // The displayed microphone state is leased; a crashed/disconnected worker must never
  // leave a listening indicator indefinitely. Removal/cancellation are safe page actions.
  leaseTimer=setInterval(()=>{
    if(Date.now()-leaseAt<=12000)return;
    if(!paused){remove();send("close");return;}
    // A passive paused indicator can remain without claiming active recording, but
    // its controls must not imply a verified connection when the worker was lost.
    if(!channelExpired){channelExpired=true;status.textContent="Paused · use toolbar";listen.disabled=true;settings.disabled=true;}
  },1000);
  return true;
}
export function updateTopbar(token:string,status:{mic:string;task:string;silent:boolean;paused?:boolean},revision:number) {
  const overlay=(globalThis as any).__hushTopbar;
  if(!overlay||overlay.token!==token||!overlay.host?.isConnected)return false;
  overlay.update(status,revision);return true;
}
export function removeTopbar(token:string){
  const overlay=(globalThis as any).__hushTopbar;if(overlay?.token===token)overlay.remove();
}
