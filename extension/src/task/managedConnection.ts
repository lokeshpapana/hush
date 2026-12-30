/** Private, per-install review provisioning. Not a credential store or public
 * extension feature. The setup helper supplies a random short-lived loopback
 * token in an extension-owned file; it is never included in source/build ZIP. */
declare const __HUSH_FRIENDLY_REVIEW__:boolean;
export const friendlyReviewEdition=typeof __HUSH_FRIENDLY_REVIEW__!=="undefined"&&__HUSH_FRIENDLY_REVIEW__===true;
export type ManagedKind="speech"|"action";
const PAIR=/^[A-Za-z0-9_-]{32,128}$/;
const ORIGIN=/^chrome-extension:\/\/[a-p]{32}$/;
export function parseManagedConnection(value:unknown,origin:string,kind:ManagedKind,now=Date.now()):string{
  if(!ORIGIN.test(origin)||!value||typeof value!=="object"||Array.isArray(value))throw Error("Hush isn't connected yet. Try typing instead.");
  const v=value as Record<string,unknown>;
  if(Object.keys(v).some(key=>!["version","origin","expiresAt","speech","action"].includes(key))||v.version!==1||v.origin!==origin||typeof v.expiresAt!=="number"||!Number.isSafeInteger(v.expiresAt)||v.expiresAt<=now||v.expiresAt-now>2*60*60*1000)throw Error("Hush connection expired. Reopen the review setup.");
  const token=v[kind];
  if(typeof token!=="string"||!PAIR.test(token))throw Error(kind==="speech"?"Voice isn't connected yet. You can still type.":"The optional answer service isn't connected yet.");
  return token;
}
export async function managedPair(kind:ManagedKind):Promise<string>{
  if(!friendlyReviewEdition||typeof chrome==="undefined"||typeof location==="undefined"||typeof window==="undefined"||window.top!==window||location.origin!=="chrome-extension://"+chrome.runtime.id||location.pathname!=="/src/topbar.control/index.html")throw Error("Hush connection isn't available here.");
  const url=chrome.runtime.getURL("managed-connection.json");
  const response=await fetch(url,{cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
  if(!response.ok||response.redirected||!response.body)throw Error("Hush connection isn't set up. You can still type a task.");
  const reader=response.body.getReader();let bytes=0;const pieces:Uint8Array[]=[];
  try{for(;;){const next=await reader.read();if(next.done)break;bytes+=next.value.length;if(bytes>2048)throw Error("Hush connection is invalid.");pieces.push(next.value);}}
  finally{try{await reader.cancel();}catch{}}
  const data=new Uint8Array(bytes);let offset=0;for(const p of pieces){data.set(p,offset);offset+=p.length;}
  return parseManagedConnection(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data)),location.origin,kind);
}
