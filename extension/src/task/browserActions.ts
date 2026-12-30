import type { NavigationPlan } from "./types";

/** Deterministic, explicitly reviewed browser navigation only; no fetch, site reads or model calls. */
const SEARCH_ENDPOINT = "https://www.google.com/search";
const WEB_APPS: Readonly<Record<string,string>> = {
  wikipedia: "https://www.wikipedia.org/",
  github: "https://github.com/",
  youtube: "https://www.youtube.com/",
  "google docs": "https://docs.google.com/",
  "google drive": "https://drive.google.com/",
};
const MAX_URL = 2048;
const MAX_QUERY = 300;
const MARKETPLACES = new Set(["chromewebstore.google.com","addons.mozilla.org","microsoftedge.microsoft.com"]);
const LOCAL_ENGINE_PORTS = new Set(["8878","8879","9137","9138"]);
const SENSITIVE_PATH = /(?:^|[\/;])(?:login|log-in|signin|sign-in|checkout|payment|payments|billing|purchase|delete|submit|oauth|authorize|reset-password|transfer|pay)(?:[\/;]|$)/i;
const EXECUTABLE_SUFFIX = /\.(?:exe|msi|bat|cmd|ps1|sh|dll|apk|scr|lnk|reg|vbs|jar|app|dmg|pkg)$/i;
const SECRET_PARAMETER = /^(?:password|passwd|passcode|otp|code|secret|token|api[ _-]?key|access[ _-]?token|refresh[ _-]?token|auth[ _-]?token|authorization|auth|session(?:[ _-]?id)?|jwt|credential|client[ _-]?secret|private[ _-]?key|signature|sig|x-amz-signature|x-amz-credential|x-goog-signature|key-pair-id)$/i;
const IMPACT_QUERY = /^(?:action|op|operation|cmd|command|method)$/i;
const IMPACT_VALUE = /^(?:delete|remove|submit|send|pay|purchase|checkout|authorize|approve|transfer|install|execute|run|reset)$/i;
const PUBLIC_EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const LONG_PRIVATE_DIGITS = /(?:^|\D)(?:\d[ -]?){12,}\d?(?=$|\D)/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const SENSITIVE_QUERY = /(?:\b(?:nvapi-|gsk_|sk-[A-Za-z0-9_-]{16,})|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:password|passcode|otp|verification code|api[ _-]?key|access token|secret|credit card|cvv|bank account)\s*(?::|=|is)\s*\S+)/i;
function hostIsOrdinary(host:string):boolean{
  const lower=host.toLowerCase().replace(/\.$/,"");
  if(!lower||MARKETPLACES.has(lower)||lower.endsWith(".invalid")||lower.endsWith(".test")||lower.endsWith(".local"))return false;
  // Literal loopback is allowed only for explicitly supplied browser navigation.
  // No automatic fetch/retrieval from it; the actual new page receives a fresh scope.
  if(lower==="localhost"||lower==="127.0.0.1"||lower==="[::1]")return true;
  if(lower.startsWith("[")||/^\d+(?:\.\d+){3}$/.test(lower)){
    const v=lower.split(".").map(Number);
    if(lower.startsWith("["))return false;
    return !(v[0]===0||v[0]===10||v[0]===127||v[0]===169&&v[1]===254||v[0]===172&&v[1]>=16&&v[1]<=31||v[0]===192&&v[1]===168||v[0]>=224);
  }
  return lower.includes(".")&&/^[a-z0-9.-]+$/.test(lower)&&lower.split(".").every(s=>!!s&&!s.startsWith("-")&&!s.endsWith("-"));
}
function normalizedHost(host:string):string{return host.toLowerCase().replace(/\.$/,"");}
function isLoopback(host:string):boolean{return ["localhost","127.0.0.1","[::1]"].includes(normalizedHost(host));}
/** Decode at most two percent-encoding layers. Invalid and still-obfuscated encodings fail closed. */
function decodeBounded(raw:string):string|null {
  let value=raw;
  for(let i=0;i<2;i++){
    if(!value.includes("%"))return value;
    // A decoded literal percent is fine if it cannot hide another encoded layer.
    if(i>0&&!/%[0-9a-f]{2}/i.test(value))return value;
    try{value=decodeURIComponent(value);}catch{return null;}
  }
  return /%[0-9a-f]{2}/i.test(value)?null:value;
}
function queryPairs(url:URL):[string,string][]|null{
  const raw=url.search.slice(1);
  if(!raw)return [];
  const pairs:[string,string][]=[];
  for(const part of raw.split("&")){
    const eq=part.indexOf("=");
    const key=decodeBounded((eq<0?part:part.slice(0,eq)).replace(/\+/g," "));
    const value=decodeBounded((eq<0?"":part.slice(eq+1)).replace(/\+/g," "));
    if(key===null||value===null||CONTROL.test(key)||CONTROL.test(value))return null;
    pairs.push([key,value]);
  }
  return pairs;
}
function secretAssignment(value:string):boolean{
  return value.split(/[?&#;]/).some(part=>part.includes("=")&&SECRET_PARAMETER.test(part.split("=")[0].trim()));
}
export function validateNavigationUrl(raw:string):string|null{
  if(!raw||raw.length>MAX_URL||/[\u0000-\u0020\u007f-\u009f\\]/.test(raw)||!/^https?:\/\//i.test(raw))return null;
  let url:URL;
  try{url=new URL(raw);}catch{return null;}
  const host=normalizedHost(url.hostname);
  if(!["http:","https:"].includes(url.protocol)||url.username||url.password||!hostIsOrdinary(host)||url.href.length>MAX_URL)return null;
  // Validate the same normalized hostname everywhere, including a trailing
  // DNS dot, and show that canonical host in the reviewed destination.
  url.hostname=host;
  const path=decodeBounded(url.pathname),fragment=decodeBounded(url.hash.slice(1)),pairs=queryPairs(url);
  if(path===null||fragment===null||pairs===null||CONTROL.test(path)||CONTROL.test(fragment)||path.includes("\\"))return null;
  if(host==="chrome.google.com"&&/\/webstore(?:\/|$)/i.test(path))return null;
  if(isLoopback(host)&&LOCAL_ENGINE_PORTS.has(url.port))return null;
  if(SENSITIVE_PATH.test(path)||SENSITIVE_PATH.test(fragment)||EXECUTABLE_SUFFIX.test(path)||secretAssignment(path)||secretAssignment(fragment)||SENSITIVE_QUERY.test(fragment)||LONG_PRIVATE_DIGITS.test(fragment)||
    pairs.some(([k,v])=>SECRET_PARAMETER.test(k.trim())||IMPACT_QUERY.test(k.trim())&&IMPACT_VALUE.test(v.trim())||secretAssignment(v)||SENSITIVE_QUERY.test(v)||LONG_PRIVATE_DIGITS.test(v)))return null;
  return url.href;
}
export function openPlan(target:string, followUp?: "summary"):NavigationPlan|null{
  let clean=target.trim().replace(/^["']|["']$/g,"");
  if(/^(?:www\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+[.!?]$/.test(clean))clean=clean.slice(0,-1);
  const namedKey=clean.toLowerCase().replace(/[.!?]$/,"");
  const named=Object.prototype.hasOwnProperty.call(WEB_APPS,namedKey)?WEB_APPS[namedKey]:undefined;
  // Bare public dotted host/path is allowed; do not guess desktop applications.
  const raw=named||(/^https?:\/\//i.test(clean)?clean:!EXECUTABLE_SUFFIX.test(clean)&&/^(?:www\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:[/:?#].*)?$/.test(clean)?"https://"+clean:"");
  const url=validateNavigationUrl(raw);
  return url?{kind:"navigation",action:"open",url,...(followUp?{followUp}:{})}:null;
}
export function validPublicQuery(query:string):boolean{
  if(!query.trim()||Array.from(query).length>MAX_QUERY||CONTROL.test(query)||SENSITIVE_QUERY.test(query)||PUBLIC_EMAIL.test(query)||LONG_PRIVATE_DIGITS.test(query))return false;
  // Public search/research must not send signed, credential or internal URLs.
  for(const match of query.matchAll(/https?:\/\/[^\s"'<>]+/gi)){
    const normalized=validateNavigationUrl(match[0]);
    if(!normalized)return false;
    try{
      const url=new URL(normalized),pairs=queryPairs(url);
      // Nested target text can hide internal hosts or URL credentials from the outer matcher.
      // Public queries conservatively reject all nested URLs (including encoded ones).
      if(isLoopback(url.hostname)||!pairs||pairs.some(([k,v])=>/https?:\/\//i.test(k+" "+v))||[url.pathname,url.hash].some(v=>/https?:\/\//i.test(decodeBounded(v)||"")))return false;
    }catch{return false;}
  }
  return true;
}
export function searchPlan(raw:string):NavigationPlan|null{
  const query=raw.trim();
  if(!validPublicQuery(query))return null;
  const url=new URL(SEARCH_ENDPOINT);
  url.searchParams.set("q",query);
  return {kind:"navigation",action:"search",url:url.href,query};
}
export function validNavigationPlan(plan:NavigationPlan):boolean{
  if(!plan||plan.kind!=="navigation")return false;
  if(plan.action==="search"){const expected=typeof plan.query==="string"?searchPlan(plan.query):null;return !!expected&&expected.url===plan.url&&!plan.followUp;}
  return plan.action==="open"&&validateNavigationUrl(plan.url)===plan.url&&plan.query===undefined&&(plan.followUp===undefined||plan.followUp==="summary");
}
export type NavigationScope = {tabId:number;windowId:number;url:string|null;panelVersion:number};
type TabCreateApi = {tabs:{create:(properties:{url:string;active:false;windowId:number})=>Promise<{id?:number;windowId?:number}>}};
export type NavigationReceipt = {tabId:number;windowId:number;requestedUrl:string;action:"open"|"search";documentVerified:false};
/** Create into the reviewed window without changing the current active document. */
export async function openReviewedTab(api:TabCreateApi,plan:NavigationPlan,scope:NavigationScope,assertScope:()=>Promise<void>):Promise<NavigationReceipt>{
  if(!validNavigationPlan(plan)||!Number.isInteger(scope.tabId)||!Number.isInteger(scope.windowId)||scope.windowId<0)throw new Error("Invalid reviewed browser destination or source window. No tab opened.");
  await assertScope();
  // Never use activeTab update, scripts, cookies, credentials, HTTP fetch or shell.
  const created=await api.tabs.create({url:plan.url,active:false,windowId:scope.windowId});
  if(!created||!Number.isInteger(created.id)||created.id===scope.tabId||created.windowId!==scope.windowId)throw new Error("Browser did not confirm a new tab in the reviewed window. Inspect your tabs; no page load was verified.");
  return {tabId:created.id!,windowId:created.windowId!,requestedUrl:plan.url,action:plan.action,documentVerified:false};
}
