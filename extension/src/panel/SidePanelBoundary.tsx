import {useEffect,useState} from "react";
import {CompactShell} from "../task/CompactShell";
import {assignPanelTarget,grantMatches,ordinaryPanelUrl,validActivation,leavesOwningWindow,type PanelGrant} from "./target";
import "./sidepanel.css";

export function SidePanelBoundary({privacyUrl}:{privacyUrl:string}) {
  const [grant,setGrant]=useState<PanelGrant|null>(null);
  const [notice,setNotice]=useState("Click the Hush toolbar icon on an ordinary webpage to activate this panel.");
  useEffect(()=>{
    let alive=true,windowId:number|undefined,current:PanelGrant|null=null,candidate:PanelGrant|null=null,generation=0;
    const usedTokens=new Set<string>();
    // Synchronous authorization revocation precedes UI state change and microphone/queue cleanup.
    const invalidate=(why:string)=>{
      const previous=current;
      generation++;current=null;candidate=null;assignPanelTarget(null);
      // Best-effort cleanup only, bound to the old authorized document. No new task.
      if(previous)void chrome.tabs.sendMessage(previous.tabId,{type:"HUSH_GUIDE_CANCEL"},{documentId:previous.documentId}).catch(()=>{});
      window.dispatchEvent(new Event("hush-voice-stop"));
      window.dispatchEvent(new Event("hush-dictation-start"));
      if(alive){setGrant(null);setNotice(why);}
    };
    const stale=()=>invalidate("Page activation ended. Click the Hush toolbar icon on the page again. If you just allowed the localhost connection, reopen Model Listen and re-enter the pairing code. The microphone stays off.");
    const activate=async(raw:unknown)=>{
      if(!alive||!validActivation(raw)||raw.windowId!==windowId||document.visibilityState!=="visible")return;
      if(usedTokens.has(raw.token)||candidate?.token===raw.token)return;
      // Stop prior UI before authorizing a different activation; never migrate queued commands.
      if(current)stale();
      const stamp=++generation;candidate=raw;
      try {
        const [tab]=await chrome.tabs.query({active:true,windowId:raw.windowId});
        if(!alive||stamp!==generation)return;
        if(!grantMatches(raw,tab)||!validActivation(raw)||document.visibilityState!=="visible"){stale();return;}
        // Confirm the exact document still exists: a same-URL reload can otherwise look identical.
        const proof=await chrome.scripting.executeScript({target:{tabId:raw.tabId,documentIds:[raw.documentId]},func:()=>null});
        if(!alive||stamp!==generation)return;
        if(!proof.some(r=>r.frameId===0&&r.documentId===raw.documentId)||!validActivation(raw)||document.visibilityState!=="visible"){stale();return;}
        // A proof and an earlier GET reply can be stale after switching away and back.
        const consumed=await chrome.runtime.sendMessage({type:"HUSH_PANEL_CONSUME_ACTIVATION",windowId:raw.windowId,token:raw.token});
        if(!alive||stamp!==generation)return;
        if(consumed?.consumed!==true||!validActivation(raw)||document.visibilityState!=="visible"){stale();return;}
        candidate=null;usedTokens.add(raw.token);current=raw;assignPanelTarget(raw);setGrant(raw);
      }catch{if(alive&&stamp===generation)stale();}
    };
    const checkActive=async()=>{
      if(!current)return;
      const bound=current;
      try{
        const [tab]=await chrome.tabs.query({active:true,windowId:bound.windowId});
        if(current===bound&&(!grantMatches(bound,tab)||document.visibilityState!=="visible"))stale();
      }catch{if(current===bound)stale();}
    };
    const onMessage=(message:any,sender:chrome.runtime.MessageSender)=>{
      // A content script/webpage cannot provide a trusted activation.
      if(sender.id!==chrome.runtime.id||sender.tab||!message)return false;
      if(message.type==="HUSH_PANEL_ACTIVATION")void activate(message.grant);
      if(message.type==="HUSH_PANEL_REJECTED"&&message.windowId===windowId)invalidate("This browser page is restricted or not ready. No microphone or task access was enabled.");
      return false;
    };
    const onActivation=(info:chrome.tabs.TabActiveInfo)=>{if(info.windowId===windowId&&(current||candidate)&&info.tabId!==(current||candidate)!.tabId)stale();};
    const onUpdated=(id:number,change:chrome.tabs.TabChangeInfo,tab:chrome.tabs.Tab)=>{
      if(tab.windowId!==windowId)return;
      if((current||candidate)?.tabId===id&&(change.status==="loading"||typeof change.url==="string"))stale();
    };
    const onRemoved=(id:number,info:chrome.tabs.TabRemoveInfo)=>{if(info.windowId===windowId&&(current||candidate)?.tabId===id)stale();};
    const onDetached=(id:number,info:chrome.tabs.TabDetachInfo)=>{if(info.oldWindowId===windowId&&(current||candidate)?.tabId===id)stale();};
    const onFocus=(id:number)=>{if(leavesOwningWindow(windowId,id))stale();};
    const onVisibility=()=>{if(document.visibilityState!=="visible")stale();};
    chrome.runtime.onMessage.addListener(onMessage);
    chrome.tabs.onActivated.addListener(onActivation);chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);chrome.tabs.onDetached.addListener(onDetached);
    chrome.windows.onFocusChanged.addListener(onFocus);
    document.addEventListener("visibilitychange",onVisibility);window.addEventListener("pagehide",stale);
    const timer=setInterval(()=>void checkActive(),1000);
    void (async()=>{
      try{
        const win=await chrome.windows.getCurrent();if(!alive||!Number.isInteger(win.id))return;
        windowId=win.id;
        const response=await chrome.runtime.sendMessage({type:"HUSH_PANEL_GET_ACTIVATION",windowId});
        if(alive&&response?.grant)await activate(response.grant);
      }catch{if(alive)stale();}
    })();
    return ()=>{
      alive=false;invalidate("Page activation ended.");clearInterval(timer);
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.tabs.onActivated.removeListener(onActivation);chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);chrome.tabs.onDetached.removeListener(onDetached);
      chrome.windows.onFocusChanged.removeListener(onFocus);
      document.removeEventListener("visibilitychange",onVisibility);window.removeEventListener("pagehide",stale);
    };
  },[]);
  return <div className="hush-sidepanel">
    {grant&&ordinaryPanelUrl(grant.url)
      ? <CompactShell key={grant.token} privacyUrl={privacyUrl}/>
      : <section className="hush-sidepanel-idle" aria-label="Hush page activation">
        <strong>Hush</strong><h1>Ready when you are.</h1><p role="status">{notice}</p>
        <p>Listening is off. Hush stays alongside an activated page; switching, reloading or closing it ends the session.</p>
        <a href={privacyUrl} target="_blank" rel="noopener noreferrer">Privacy</a>
      </section>}
  </div>;
}
