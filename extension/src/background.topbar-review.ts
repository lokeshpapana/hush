// Local fixture only: top-level trusted extension-owned controls and an unprivileged page indicator.
import {PANEL_GRANT_MAX_AGE,grantMatches,type PanelGrant} from "./panel/target";
import {TOPBAR_CONTROL_PATH,TOPBAR_PORT,topbarUrl,topbarDev,allowedAction,allowedFocus,usableControlWindow,TopbarFocusSettler,cleanStatus,type OverlayStatus} from "./panel/topbarProtocol";
import {mountTopbar,updateTopbar,removeTopbar} from "./panel/topbarOverlay";
import {inspectTopbarPage} from "./panel/topbarPageProof";
import {textOnlyEdition,designReviewEdition} from "./task/textEdition";
type Session={grant:PanelGrant;epoch:number;controlWindow?:number;controlTab?:number;controlDocument?:string;consumed:boolean;opening:boolean;paused:boolean;status:OverlayStatus;revision:number;port?:chrome.runtime.Port;focus?:TopbarFocusSettler};
const sessions=new Map<number,Session>(),epochs=new Map<number,number>(),attachingTabs=new Map<number,number>();
function bump(win:number){const epoch=(epochs.get(win)||0)+1;epochs.set(win,epoch);return epoch;}
function alive(s:Session){return epochs.get(s.grant.windowId)===s.epoch&&sessions.get(s.grant.windowId)===s;}
function controlUrl(token:string){return chrome.runtime.getURL(TOPBAR_CONTROL_PATH)+"#"+token;}
function publish(message:unknown){void chrome.runtime.sendMessage(message).catch(()=>{});}
function invalidate(win:number){
  bump(win);attachingTabs.delete(win);const s=sessions.get(win);sessions.delete(win);
  if(!s)return;
  s.focus?.cancel();
  publish({type:"HUSH_TOPBAR_REVOKED",token:s.grant.token});
  if(textOnlyEdition||designReviewEdition)void chrome.tabs.sendMessage(s.grant.tabId,{type:"HUSH_GUIDE_CANCEL"},{documentId:s.grant.documentId}).catch(()=>{});
  try{s.port?.disconnect();}catch{}
  void chrome.scripting.executeScript({target:{tabId:s.grant.tabId,documentIds:[s.grant.documentId]},func:removeTopbar,args:[s.grant.token]}).catch(()=>{});
  if(s.controlWindow!==undefined)void chrome.windows.remove(s.controlWindow).catch(()=>{});
}
function lookup(token:unknown){if(typeof token!=="string")return undefined;return [...sessions.values()].find(s=>s.grant.token===token&&alive(s));}
function trustedController(s:Session,sender:chrome.runtime.MessageSender){
  return sender.id===chrome.runtime.id&&sender.url===controlUrl(s.grant.token)&&sender.frameId===0&&
    typeof sender.documentId==="string"&&!!sender.documentId&&sender.tab?.windowId===s.controlWindow&&
    sender.tab?.id===s.controlTab&&(!s.controlDocument||s.controlDocument===sender.documentId);
}
function trustedOverlay(s:Session,sender:chrome.runtime.MessageSender){
  return sender.id===chrome.runtime.id&&sender.frameId===0&&sender.tab?.id===s.grant.tabId&&
    sender.tab?.windowId===s.grant.windowId&&sender.documentId===s.grant.documentId&&sender.url===s.grant.url;
}
function blockedBadge(tabId:number,text:string){
  if(!topbarDev)return;
  void chrome.action.setBadgeText({tabId,text}).catch(()=>{});
  void chrome.action.setTitle({tabId,title:text?"Hush stopped: protected or unverified page. Microphone off.":"Hush experimental topbar"}).catch(()=>{});
}
async function checkPage(s:Session){
  if(!topbarDev)return true;
  try{
    if(!topbarUrl(s.grant.url))return false;
    const proof=await chrome.scripting.executeScript({target:{tabId:s.grant.tabId,documentIds:[s.grant.documentId]},func:inspectTopbarPage,args:[s.grant.url]});
    return proof.some(r=>r.frameId===0&&r.documentId===s.grant.documentId&&r.result?.ok===true);
  }catch{return false;}
}
async function update(s:Session){
  if(!alive(s))return;
  try{
    if(!await checkPage(s)){if(alive(s)){blockedBadge(s.grant.tabId,"!");invalidate(s.grant.windowId);}return;}
    if(!alive(s))return;
    // A newer status may arrive during async metadata proof. Use latest state.
    const result=await chrome.scripting.executeScript({target:{tabId:s.grant.tabId,documentIds:[s.grant.documentId]},func:updateTopbar,args:[s.grant.token,s.status,++s.revision]});
    if(alive(s)&&!result.some(x=>x.frameId===0&&x.result===true))invalidate(s.grant.windowId);
  }catch{if(alive(s))invalidate(s.grant.windowId);}
}
chrome.action.onClicked.addListener(tab=>{
  if(!tab.active||typeof tab.id!=="number"||!Number.isInteger(tab.windowId))return;
  if(!topbarUrl(tab.url)){if(topbarDev)invalidate(tab.windowId);blockedBadge(tab.id,"!");return;}
  const tabId=tab.id,windowId=tab.windowId;invalidate(windowId);const epoch=epochs.get(windowId)!;attachingTabs.set(windowId,tabId);
  void(async()=>{
    let s:Session|undefined;
    try{
      const proof=topbarDev
       ? await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:inspectTopbarPage,args:[tab.url!]})
       : await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:()=>null});
      const top=proof.find(r=>r.frameId===0);
      if(topbarDev&&(!top||typeof top.result!=="object"||top.result===null||!("ok" in top.result)||top.result.ok!==true)){
        if(epochs.get(windowId)===epoch){blockedBadge(tabId,"!");invalidate(windowId);}return;
      }
      const documentId=top?.documentId;
      if(!documentId||epochs.get(windowId)!==epoch)return;
      const grant:PanelGrant={tabId,windowId,documentId,url:tab.url!,token:crypto.randomUUID(),issuedAt:Date.now()};
      if(!grantMatches(grant,await chrome.tabs.get(tabId))||epochs.get(windowId)!==epoch)return;
      const focused=await chrome.windows.getLastFocused();
      if(epochs.get(windowId)!==epoch||focused.id!==windowId||focused.focused!==true)return;
      blockedBadge(tabId,"");
      s={grant,epoch,consumed:false,opening:true,paused:false,status:{mic:"off",task:"idle",silent:false},revision:0};sessions.set(windowId,s);
      const overlay=await chrome.scripting.executeScript({target:{tabId,documentIds:[documentId]},func:mountTopbar,args:[grant.token,textOnlyEdition]});
      if(!alive(s)||!overlay.some(x=>x.result===true)){if(alive(s))invalidate(windowId);return;}
      // This is top-level browser-owned extension UI, never framed by the webpage.
      const win=await chrome.windows.create({url:controlUrl(grant.token),type:"popup",width:designReviewEdition?500:380,height:designReviewEdition?235:textOnlyEdition?440:260,focused:true});
      if(!alive(s)){if(win?.id!==undefined)void chrome.windows.remove(win.id).catch(()=>{});return;}
      if(win?.id===undefined){invalidate(windowId);return;}
      s.controlWindow=win.id;
      const tabs=win.tabs?.length?win.tabs:await chrome.tabs.query({windowId:win.id});
      if(!alive(s))return;
      if(tabs.length!==1||tabs[0]?.id===undefined){invalidate(windowId);return;}
      s.controlTab=tabs[0].id;s.opening=false;
      const owned=s;
      s.focus=new TopbarFocusSettler(id=>alive(owned)&&allowedFocus(windowId,owned.controlWindow,id),
        ()=>chrome.windows.getLastFocused(),()=>{if(alive(owned))invalidate(windowId);});
      const focus=await chrome.windows.getLastFocused();
      if(alive(s))s.focus.changed(focus.focused===true?(focus.id??-1):-1);
    }catch{if(epochs.get(windowId)===epoch){blockedBadge(tabId,"!");invalidate(windowId);}}
  })();
});
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(!m||sender.id!==chrome.runtime.id)return false;
  const s=lookup(m.token);if(!s)return false;
  if(m.type==="HUSH_TOPBAR_SAFE_ACTION"){
    if(!trustedOverlay(s,sender)||!allowedAction(m.action))return false;
    if(m.action==="close")invalidate(s.grant.windowId);
    else if(m.action==="focus"||m.action==="settings"){
      if(s.controlWindow!==undefined)void chrome.windows.update(s.controlWindow,{focused:true}).catch(()=>invalidate(s.grant.windowId));
      if(m.action==="settings")publish({type:"HUSH_TOPBAR_CONTROL",token:s.grant.token,action:"settings"});
    }else {
      // Only harmless cancellation/silent requests can arrive from the page overlay.
      publish({type:"HUSH_TOPBAR_CONTROL",token:s.grant.token,action:m.action});
    }
    reply({ok:true});return false;
  }
  if(!trustedController(s,sender))return false;
  if(m.type==="HUSH_TOPBAR_GET"){
    if(!s.consumed&&Date.now()-s.grant.issuedAt<=PANEL_GRANT_MAX_AGE)reply({grant:s.grant,controlWindow:s.controlWindow});
    else reply({grant:null});
  }else if(m.type==="HUSH_TOPBAR_CONSUME"){
    const consumed=!s.consumed&&Date.now()-s.grant.issuedAt<=PANEL_GRANT_MAX_AGE;
    if(consumed){s.consumed=true;s.controlDocument=sender.documentId;}
    reply({consumed});
  }else if(m.type==="HUSH_TOPBAR_END"){invalidate(s.grant.windowId);reply({ok:true});}
  return false;
});
// A Chromium occlusion-hidden controller may keep a passive mic-off bar on the same
// exact target. Its local task activation is already synchronously revoked and cannot
// be resumed from this token. A new toolbar click is required for any fresh session.
function pauseHiddenController(s:Session){
  if(!alive(s)||s.paused)return;
  s.paused=true;s.status={mic:"off",task:"idle",silent:false,paused:true};
  void update(s);
  void Promise.all([chrome.windows.get(s.controlWindow!),chrome.windows.getLastFocused()]).then(([win,focused])=>{
    if(!alive(s))return;
    if(!usableControlWindow(win)){invalidate(s.grant.windowId);return;}
    s.focus?.changed(focused.focused===true?(focused.id??-1):-1);
  }).catch(()=>{if(alive(s))invalidate(s.grant.windowId);});
}
// A verified control port and heartbeat keep the nonpersistent MV3 worker session alive.
chrome.runtime.onConnect.addListener(port=>{
  if(!port.name.startsWith(TOPBAR_PORT)||!port.sender){port.disconnect();return;}
  const s=lookup(port.name.slice(TOPBAR_PORT.length));
  if(!s||!s.consumed||s.port||!trustedController(s,port.sender)){port.disconnect();return;}
  s.port=port;
  port.onDisconnect.addListener(()=>{if(alive(s))invalidate(s.grant.windowId);});
  port.onMessage.addListener(message=>{
    if(!alive(s)||!message)return;
    if(message.type==="HUSH_TOPBAR_STATUS"){
      if(s.paused)return; // delayed active status cannot revive a paused microphone
      const status=cleanStatus(message.status);
      if(status){s.status=status;void update(s);}
    }else if(message.type==="HUSH_TOPBAR_PAUSE_HIDDEN"){
      pauseHiddenController(s);
    }else if(message.type==="HUSH_TOPBAR_HEARTBEAT"){
      void Promise.all([chrome.tabs.get(s.grant.tabId),chrome.windows.get(s.controlWindow!)]).then(([tab,win])=>{
        if(!alive(s))return;
        if(!grantMatches(s.grant,tab)||!usableControlWindow(win)){invalidate(s.grant.windowId);return;}
        // Read the latest status, never re-publish an old listening state after a later stop.
        void update(s);
      }).catch(()=>{if(alive(s))invalidate(s.grant.windowId);});
    }
  });
  port.postMessage({type:"HUSH_TOPBAR_CONNECTED"});
});
chrome.tabs.onActivated.addListener(({windowId,tabId})=>{if(attachingTabs.has(windowId)&&attachingTabs.get(windowId)!==tabId)invalidate(windowId);});
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if(attachingTabs.get(tab.windowId)===id&&(change.status==="loading"||typeof change.url==="string"))invalidate(tab.windowId);
  for(const s of sessions.values())if(s.controlTab===id&&s.consumed&&(change.status==="loading"||typeof change.url==="string"))invalidate(s.grant.windowId);
});
chrome.tabs.onRemoved.addListener((id,info)=>{if(attachingTabs.get(info.windowId)===id)invalidate(info.windowId);for(const s of sessions.values())if(s.controlTab===id)invalidate(s.grant.windowId);});
chrome.tabs.onDetached.addListener((id,info)=>{if(attachingTabs.get(info.oldWindowId)===id)invalidate(info.oldWindowId);for(const s of sessions.values())if(s.controlTab===id)invalidate(s.grant.windowId);});
chrome.windows.onFocusChanged.addListener(id=>{
  for(const s of sessions.values())if(!s.opening)s.focus?.changed(id);
});
chrome.windows.onRemoved.addListener(id=>{
  for(const s of sessions.values())if(s.controlWindow===id||s.grant.windowId===id)invalidate(s.grant.windowId);
  if(attachingTabs.has(id))invalidate(id);epochs.delete(id);
});

chrome.windows.onBoundsChanged?.addListener(win=>{
  if(win.state!=="minimized")return;
  for(const s of sessions.values())if(s.controlWindow===win.id||s.grant.windowId===win.id)invalidate(s.grant.windowId);
});
