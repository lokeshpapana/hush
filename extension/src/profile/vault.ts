import {validateEntries,type ProfileEntry} from "./policy";
// Device-local encrypted data. Never send to companion/AI or store the passphrase.
const VAULT_KEY="hush-encrypted-profile-v1";
const ITERATIONS=600_000;
type Stored={version:1;salt:number[];iv:number[];cipher:number[]};
export type Unlocked={key:CryptoKey;salt:Uint8Array;entries:ProfileEntry[]};
const byteArray=(a:unknown,max:number)=>Array.isArray(a)&&a.length<=max&&a.every(v=>Number.isInteger(v)&&v>=0&&v<=255);
function readMeta(storage:Storage):Stored|null {
 const raw=storage.getItem(VAULT_KEY);if(!raw)return null;
 if(raw.length>2_000_000)throw Error("Vault is too large or invalid.");
 const meta:Stored=JSON.parse(raw);
 if(meta.version!==1||!byteArray(meta.salt,16)||meta.salt.length!==16||!byteArray(meta.iv,12)||meta.iv.length!==12||!byteArray(meta.cipher,450_000)||meta.cipher.length<16)throw Error("Vault data is invalid.");
 return meta;
}
export function hasVault(storage=localStorage){return storage.getItem(VAULT_KEY)!==null;}
export function deleteVault(storage=localStorage){storage.removeItem(VAULT_KEY);}
async function derive(passphrase:string,salt:Uint8Array){
 if(Array.from(passphrase).length<12||Array.from(passphrase).length>128)throw Error("Choose a profile passphrase of 12–128 characters.");
 const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(passphrase),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",iterations:ITERATIONS,salt:salt as Uint8Array<ArrayBuffer>},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function saveVault(vault:Unlocked,entries:ProfileEntry[],storage=localStorage){
 const clean=validateEntries(entries);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},vault.key,new TextEncoder().encode(JSON.stringify(clean)));
 const meta:Stored={version:1,salt:Array.from(vault.salt),iv:Array.from(iv),cipher:Array.from(new Uint8Array(encrypted))};
 storage.setItem(VAULT_KEY,JSON.stringify(meta));
 return {...vault,entries:clean};
}
export async function createVault(passphrase:string,storage=localStorage):Promise<Unlocked>{
 if(hasVault(storage))throw Error("A profile already exists. Unlock it instead.");
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await derive(passphrase,salt);
 return saveVault({key,salt,entries:[]},[],storage);
}
export async function unlockVault(passphrase:string,storage=localStorage):Promise<Unlocked>{
 const meta=readMeta(storage);if(!meta)throw Error("No profile found.");
 const salt=new Uint8Array(meta.salt);
 try{
  const key=await derive(passphrase,salt);
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(meta.iv)},key,new Uint8Array(meta.cipher));
  const entries=validateEntries(JSON.parse(new TextDecoder().decode(plain)));
  return {key,salt,entries};
 }catch{throw Error("Cannot unlock this profile. Check your passphrase.");}
}
