// Visible side-panel activation only. No microphone, persistent data, content collection or host permissions.
import {PANEL_PATH,PANEL_GRANT_MAX_AGE,ordinaryPanelUrl,grantMatches,leavesOwningWindow,type PanelGrant} from "./panel/target";
const pending = new Map<number,PanelGrant>();
const epochs = new Map<number,number>();
const activatingTabs = new Map<number,number>();
const bump = (id:number) => { const n=(epochs.get(id)||0)+1; epochs.set(id,n); return n; };
const revoke = (windowId:number) => { bump(windowId); pending.delete(windowId); activatingTabs.delete(windowId); };
function publish(message:unknown) { void chrome.runtime.sendMessage(message).catch(()=>{}); }
function expires(grant:PanelGrant) { return Date.now() - grant.issuedAt > PANEL_GRANT_MAX_AGE; }
chrome.action.onClicked.addListener(tab => {
  if (typeof tab.id !== "number" || !Number.isInteger(tab.windowId)) return;
  const tabId=tab.id,windowId=tab.windowId,epoch=bump(windowId);
  pending.delete(windowId);activatingTabs.set(windowId,tabId);
  // User gesture must reach sidePanel.open synchronously, before awaiting browser APIs.
  if (!chrome.sidePanel?.open) return;
  let opened:Promise<void>;
  try{opened=chrome.sidePanel.open({windowId});}catch{revoke(windowId);return;}
  void (async()=>{
    try {
      await opened;
      if (!tab.active || !ordinaryPanelUrl(tab.url)) {
        if(epochs.get(windowId)===epoch)publish({type:"HUSH_PANEL_REJECTED",windowId});
        return;
      }
      // Prove that activeTab applies to the top-level ordinary document and obtain its opaque id.
      // This no-op script neither reads user data nor changes the page.
      const results=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:()=>null});
      const documentId=results.find(r=>r.frameId===0)?.documentId;
      if (!documentId || epochs.get(windowId)!==epoch) return;
      const grant:PanelGrant={token:crypto.randomUUID(),tabId,windowId,url:tab.url,documentId,issuedAt:Date.now()};
      const live=await chrome.tabs.get(tabId);
      if (epochs.get(windowId)!==epoch || !grantMatches(grant,live)) return;
      pending.set(windowId,grant);
      publish({type:"HUSH_PANEL_ACTIVATION",grant});
    } catch {
      if(epochs.get(windowId)===epoch)publish({type:"HUSH_PANEL_REJECTED",windowId});
    }
  })();
});
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  // Only our trusted extension panel may consume a short-lived one-time activation.
  if(sender.id!==chrome.runtime.id || sender.url!==chrome.runtime.getURL(PANEL_PATH) || !message ||
      !Number.isInteger(message.windowId))return false;
  const grant=pending.get(message.windowId);
  if(message.type==="HUSH_PANEL_GET_ACTIVATION"){
    if(grant&&expires(grant))pending.delete(message.windowId);
    reply(grant&&!expires(grant)?{grant}:{grant:null});
  } else if(message.type==="HUSH_PANEL_CONSUME_ACTIVATION"){
    const consumed=!!grant&&!expires(grant)&&grant.token===message.token;
    if(consumed||(grant&&expires(grant)))pending.delete(message.windowId);
    reply({consumed});
  }
  return false;
});
// Invalidate activation even while proof is in flight; same-URL reload and fragment changes require fresh clicks.
chrome.tabs.onActivated.addListener(({windowId,tabId})=>{if(activatingTabs.has(windowId)&&activatingTabs.get(windowId)!==tabId)revoke(windowId);});
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if(activatingTabs.get(tab.windowId)===id&&(change.status==="loading"||typeof change.url==="string"))revoke(tab.windowId);
});
chrome.tabs.onRemoved.addListener((id,info)=>{if(activatingTabs.get(info.windowId)===id)revoke(info.windowId);});
chrome.tabs.onDetached.addListener((id,info)=>{if(activatingTabs.get(info.oldWindowId)===id)revoke(info.oldWindowId);});
chrome.windows.onRemoved.addListener(id=>{pending.delete(id);epochs.delete(id);activatingTabs.delete(id);});
chrome.windows.onFocusChanged.addListener(id=>{
  for (const win of epochs.keys()) if (leavesOwningWindow(win,id)) revoke(win);
});
