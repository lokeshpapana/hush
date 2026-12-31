import {useEffect,useState,useRef} from "react";
import {designReviewEdition} from "../task/textEdition";
import {DesignShell} from "../task/DesignShell";
import {TextOnlyShell} from "../task/TextOnlyShell";
import {assignPanelTarget,grantMatches,validActivation,type PanelGrant} from "./target";
import {topbarUrl,topbarDev,allowedFocus,usableControlWindow,TopbarFocusSettler,TOPBAR_PORT,TOPBAR_HEARTBEAT_MS,type OverlayStatus} from "./topbarProtocol";
import {inspectTopbarPage} from "./topbarPageProof";
import "./topbar-control.css";
const PRIVACY="https://github.com/lokeshpapana/hush/blob/dot/hush-local-speech-sidepanel-review-20261230/store-assets/PRIVACY_1_1.md";
export function TextOnlyBoundary({token}:{token:string}){
  const [grant,setGrant]=useState<PanelGrant|null>(null);
  const [notice,setNotice]=useState("Waiting for a toolbar-authorized eligible page.");
  const current=useRef<PanelGrant|null>(null);
  const channel=useRef<chrome.runtime.Port|null>(null);
  const status=(value:OverlayStatus)=>{
    if(current.current&&channel.current){try{channel.current.postMessage({type:"HUSH_TOPBAR_STATUS",status:value});}catch{window.dispatchEvent(new Event("hush-topbar-channel-lost"));}}
  };
  useEffect(()=>{
    let alive=true,generation=0,controlWindow:number|undefined,candidate:PanelGrant|null=null,paused:PanelGrant|null=null;
    let focus:TopbarFocusSettler|undefined;
    const revoke=(why:string,notifyWorker=true)=>{
      generation++;current.current=null;candidate=null;paused=null;assignPanelTarget(null);focus?.cancel();
      const port=channel.current;channel.current=null;try{port?.disconnect();}catch{}
      window.dispatchEvent(new Event("hush-voice-stop"));window.dispatchEvent(new Event("hush-dictation-start"));
      if(alive){setGrant(null);setNotice(why);}
      if(notifyWorker&&token)void chrome.runtime.sendMessage({type:"HUSH_TOPBAR_END",token}).catch(()=>{});
    };
    const stale=()=>revoke("Page activation ended. Click Hush on an eligible page again.");
    const activeGrant=()=>current.current||candidate||paused;
    // Hidden/occluded controls must lose actual page authority and mic immediately.
    // Keep only the verified port for a passive mic-off indicator; never remount.
    const pauseHidden=()=>{
      const g=current.current,port=channel.current;
      if(paused)return;
      if(!g||!port){stale();return;}
      paused=g;generation++;current.current=null;candidate=null;assignPanelTarget(null);
      window.dispatchEvent(new Event("hush-voice-stop"));window.dispatchEvent(new Event("hush-dictation-start"));
      if(alive){setGrant(null);setNotice("Paused: trusted controls hidden. Waiting tasks cleared. Click Hush on the eligible webpage again to start a fresh session.");}
      try{port.postMessage({type:"HUSH_TOPBAR_PAUSE_HIDDEN"});}catch{stale();}
    };
    focus=new TopbarFocusSettler(id=>{const g=activeGrant();return !!g&&allowedFocus(g.windowId,controlWindow,id);},
      ()=>chrome.windows.getLastFocused(),()=>{if(activeGrant())stale();});

    const onMessage=(message:any,sender:chrome.runtime.MessageSender)=>{
      if(sender.id!==chrome.runtime.id||sender.tab||message?.token!==token)return false;
      if(message.type==="HUSH_TOPBAR_REVOKED"){revoke("Page activation ended.",false);return false;}
      if(message.type==="HUSH_TOPBAR_CONTROL"&&current.current){
        if(message.action==="stop")window.dispatchEvent(new Event("hush-voice-stop"));
        if(message.action==="silent")window.dispatchEvent(new Event("hush-topbar-silent"));
        if(message.action==="settings")window.dispatchEvent(new Event("hush-topbar-settings"));
      }return false;
    };
    const onActivated=(i:chrome.tabs.TabActiveInfo)=>{const g=activeGrant();if(g&&i.windowId===g.windowId&&i.tabId!==g.tabId)stale();};
    const onUpdated=(id:number,change:chrome.tabs.TabChangeInfo)=>{if(activeGrant()?.tabId===id&&(change.status==="loading"||typeof change.url==="string"))stale();};
    const onRemoved=(id:number)=>{if(activeGrant()?.tabId===id)stale();};
    const onFocus=(id:number)=>{if(activeGrant())focus?.changed(id);};
    const onVisibility=()=>{if(document.visibilityState!=="visible")pauseHidden();};
    const onBounds=(win:chrome.windows.Window)=>{const g=activeGrant();if(g&&win.state==="minimized"&&(win.id===controlWindow||win.id===g.windowId))stale();};
    const checkActive=async()=>{
      const g=current.current||paused;if(!g)return;
      try{
        const [[tab],win]=await Promise.all([chrome.tabs.query({active:true,windowId:g.windowId}),chrome.windows.get(controlWindow!)]);
        if(activeGrant()!==g)return;
        if(!grantMatches(g,tab)||!usableControlWindow(win)){stale();return;}
        if(current.current===g&&document.visibilityState!=="visible")pauseHidden();
      }catch{if(activeGrant()===g)stale();}
    };
    if(window.parent!==window||!token){setNotice("Invalid control surface. No page access.");return;}
    chrome.runtime.onMessage.addListener(onMessage);chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);chrome.tabs.onRemoved.addListener(onRemoved);chrome.tabs.onDetached.addListener(onRemoved);
    chrome.windows.onFocusChanged.addListener(onFocus);chrome.windows.onBoundsChanged?.addListener(onBounds);document.addEventListener("visibilitychange",onVisibility);window.addEventListener("pagehide",stale);window.addEventListener("hush-topbar-channel-lost",stale);window.addEventListener("hush-topbar-sensitive-page",stale);
    const timer=setInterval(()=>void checkActive(),1000);
    const heartbeat=setInterval(()=>{if(channel.current){try{channel.current.postMessage({type:"HUSH_TOPBAR_HEARTBEAT"});}catch{stale();}}},TOPBAR_HEARTBEAT_MS);
    void(async()=>{
      try{
        const win=await chrome.windows.getCurrent();if(!alive||win.id===undefined||!usableControlWindow(win))return;
        controlWindow=win.id;const stamp=++generation;
        // Background may still be recording the just-created browser window. Retry only a short,
        // bounded descriptor lookup, never a task or microphone action.
        let response:any=null;
        for(let i=0;i<12&&alive&&stamp===generation;i++){
          try{response=await chrome.runtime.sendMessage({type:"HUSH_TOPBAR_GET",token});}catch{}
          if(response?.grant)break;
          await new Promise(r=>setTimeout(r,120));
        }
        if(!alive||stamp!==generation)return;
        const raw=response?.grant;
        if(!validActivation(raw)||!topbarUrl(raw.url)||response.controlWindow!==controlWindow||document.visibilityState!=="visible"){stale();return;}
        candidate=raw;
        const [tab]=await chrome.tabs.query({active:true,windowId:raw.windowId});
        if(!alive||stamp!==generation)return;
        if(!grantMatches(raw,tab)){stale();return;}
        const proof=topbarDev?await chrome.scripting.executeScript({target:{tabId:raw.tabId,documentIds:[raw.documentId]},func:inspectTopbarPage,args:[raw.url]}):await chrome.scripting.executeScript({target:{tabId:raw.tabId,documentIds:[raw.documentId]},func:()=>null});
        if(!alive||stamp!==generation)return;
        if(!proof.some(r=>r.frameId===0&&r.documentId===raw.documentId&&(!topbarDev||!!r.result&&typeof r.result==="object"&&"ok" in r.result&&r.result.ok===true))){stale();return;}
        const consumed=await chrome.runtime.sendMessage({type:"HUSH_TOPBAR_CONSUME",token});
        if(!alive||stamp!==generation)return;
        if(consumed?.consumed!==true||!validActivation(raw)||document.visibilityState!=="visible"){stale();return;}
        const port=chrome.runtime.connect({name:TOPBAR_PORT+token});channel.current=port;
        const connected=await new Promise<boolean>(resolve=>{
          let settled=false;const finish=(ok:boolean)=>{if(settled)return;settled=true;clearTimeout(wait);resolve(ok);};
          const wait=setTimeout(()=>finish(false),2000);
          port.onMessage.addListener(m=>{if(m?.type==="HUSH_TOPBAR_CONNECTED")finish(true);});
          port.onDisconnect.addListener(()=>{finish(false);if(channel.current===port){channel.current=null;stale();}});
        });
        if(!alive||stamp!==generation)return;
        if(!connected||channel.current!==port||document.visibilityState!=="visible"){stale();return;}
        candidate=null;current.current=raw;assignPanelTarget(raw);setGrant(raw);
      }catch{if(alive)stale();}
    })();
    return()=>{
      alive=false;revoke("Control window closed.");clearInterval(timer);clearInterval(heartbeat);
      chrome.runtime.onMessage.removeListener(onMessage);chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);chrome.tabs.onRemoved.removeListener(onRemoved);chrome.tabs.onDetached.removeListener(onRemoved);
      chrome.windows.onFocusChanged.removeListener(onFocus);chrome.windows.onBoundsChanged?.removeListener(onBounds);document.removeEventListener("visibilitychange",onVisibility);window.removeEventListener("pagehide",stale);window.removeEventListener("hush-topbar-channel-lost",stale);window.removeEventListener("hush-topbar-sensitive-page",stale);
    };
  },[token]);
  useEffect(()=>{
    if(!grant||!designReviewEdition)return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const adjust=()=>{clearTimeout(timer);timer=setTimeout(async()=>{
      try{const win=await chrome.windows.getCurrent();if(win.id===undefined||!usableControlWindow(win))return;
        const main=document.querySelector(".hush-topbar-trusted");if(!main)return;
        const chromeHeight=Math.max(42,window.outerHeight-window.innerHeight);
        const desired=Math.min(Math.max(220,Math.ceil(main.getBoundingClientRect().height+chromeHeight+4)),Math.max(220,screen.availHeight-45));
        if(Math.abs((win.height??desired)-desired)>8)await chrome.windows.update(win.id,{height:desired});
      }catch{/* browser may decline resize; panel stays scrollable */}
    },80);};
    const observer=new ResizeObserver(adjust);const el=document.querySelector(".hush-topbar-trusted");if(el)observer.observe(el);adjust();return()=>{clearTimeout(timer);observer.disconnect();};
  },[grant]);
  const Shell=designReviewEdition?DesignShell:TextOnlyShell;
  return <main className="hush-topbar-trusted">
    <div className="hush-trusted-caption">Hush · {topbarDev?"experimental dev":"local fixture"} · trusted controls</div>
    {grant?<Shell key={grant.token} privacyUrl={PRIVACY} onOverlayStatus={status} onClose={()=>{void chrome.runtime.sendMessage({type:"HUSH_TOPBAR_END",token}).catch(()=>{});window.close();}}/>:
      <section className="hush-topbar-wait"><p role="status">{notice}</p><p>Start only from the extension toolbar. The page bar cannot authorize actions.</p></section>}
  </main>;
}
