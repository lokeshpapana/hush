import {inspectTopbarPage} from "./topbarPageProof";
declare const __HUSH_TOPBAR_DEV__:boolean;
// The ordinary popup builds do not enable this boundary. Store-next opts in before mounting.
export const PANEL_PATH = "src/popup.store-next/index.html";
export type PanelGrant = { token: string; tabId: number; windowId: number; url: string; documentId: string; issuedAt: number };
export type PanelTab = Pick<chrome.tabs.Tab,"id"|"windowId"|"url"|"active">;
export const PANEL_GRANT_MAX_AGE = 10_000;
let enforced = false;
let current: PanelGrant | null = null;
let activationVersion=0;

export function ordinaryPanelUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
    const host=url.hostname.toLowerCase().replace(/\.+$/,"");
    if (["chromewebstore.google.com","addons.mozilla.org","microsoftedge.microsoft.com"].includes(host)) return false;
    if (host === "chrome.google.com" && url.pathname.startsWith("/webstore")) return false;
    // Conservative additional gate for obvious login, verification and payment routes.
    // Existing DOM/credential/guide checks still apply; a URL check is not proof of general page safety.
    return !/(?:^|\/)(?:login|log-in|signin|sign-in|password|reset-password|checkout|billing|payment|verify|verification|oauth|auth)(?:\/|$)/i.test(decodeURIComponent(url.pathname));
  } catch { return false; }
}
// Focus moving between panel and webpage is not a browser-window change.
export const leavesOwningWindow=(owner:number|undefined, focused:number)=>owner!==undefined&&owner!==focused;
export function grantMatches(grant: PanelGrant | null, tab: PanelTab | undefined): boolean {
  return !!grant && !!tab && tab.active === true && tab.id === grant.tabId && tab.windowId === grant.windowId &&
    tab.url === grant.url && ordinaryPanelUrl(tab.url) && !!grant.documentId;
}
export function validActivation(raw: unknown, now = Date.now()): raw is PanelGrant {
  if (!raw || typeof raw !== "object") return false;
  const g = raw as PanelGrant;
  return typeof g.token === "string" && g.token.length > 8 && Number.isInteger(g.tabId) &&
    Number.isInteger(g.windowId) && typeof g.documentId === "string" && !!g.documentId &&
    ordinaryPanelUrl(g.url) && typeof g.issuedAt === "number" && now >= g.issuedAt &&
    now - g.issuedAt <= PANEL_GRANT_MAX_AGE;
}
export function enablePanelTarget() { enforced = true; current = null; activationVersion++; }
export function assignPanelTarget(grant: PanelGrant | null) { if (enforced && current!==grant) {current = grant;activationVersion++;} }
export function capturePanelVersion() { return activationVersion; }
export function guardPanelVersion(version:number) {
  if(enforced&&(!current||activationVersion!==version))throw Error("Hush page activation ended. Start a fresh reviewed task.");
}
export function guardPanelTab(tab: PanelTab | undefined) {
  if (enforced && !grantMatches(current, tab)) throw Error("Hush is not activated for this exact page. Click its toolbar icon again.");
}
/** Trusted control windows query the originally activated browser window, not themselves. */
export async function queryAuthorizedActiveTab(api:typeof chrome):Promise<chrome.tabs.Tab|undefined>{
  if(enforced&&!current)throw Error("Hush page activation ended. Click the toolbar icon again.");
  const version=capturePanelVersion();
  const [tab]=await api.tabs.query(enforced&&current?{active:true,windowId:current.windowId}:{active:true,currentWindow:true});
  guardPanelVersion(version);guardPanelTab(tab);
  // Experimental ordinary-page build: also re-check current metadata just before task/guide/profile access.
  if(typeof __HUSH_TOPBAR_DEV__!=="undefined"&&__HUSH_TOPBAR_DEV__&&enforced&&current){
    const grant=current;let safe=false;
    try{
      const proof=await api.scripting.executeScript({target:{tabId:grant.tabId,documentIds:[grant.documentId]},func:inspectTopbarPage,args:[grant.url]});
      guardPanelVersion(version);safe=proof.some(r=>r.frameId===0&&r.documentId===grant.documentId&&r.result?.ok===true);
    }catch{}
    guardPanelVersion(version);
    if(!safe){if(typeof window!=="undefined")window.dispatchEvent(new Event("hush-topbar-sensitive-page"));throw Error("Protected or unverified page. Hush stopped; reactivate on an eligible page.");}
  }
  guardPanelVersion(version);return tab;
}
function targetDocument(tabId: number): string | undefined {
  if (!enforced) return undefined;
  if (!current || current.tabId !== tabId || !current.documentId) throw Error("Hush page activation ended. Click the toolbar icon again.");
  return current.documentId;
}
// Binding the browser message or injection to documentId closes same-URL reload races.
export function scopedSendMessage(api: typeof chrome, tabId: number, message: unknown) {
  const documentId = targetDocument(tabId);
  return documentId ? api.tabs.sendMessage(tabId, message, {documentId}) : api.tabs.sendMessage(tabId, message);
}
export function scopedExecuteScript(api: typeof chrome, tabId: number, files: string[]) {
  const documentId = targetDocument(tabId);
  const target = documentId ? {tabId,documentIds:[documentId]} : {tabId};
  return api.scripting.executeScript({target,files});
}
