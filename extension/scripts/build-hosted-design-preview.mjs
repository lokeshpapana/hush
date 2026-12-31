/** Static practice-only companion. Never grants external tabs, provider access, or audio permissions. */
import {build} from "esbuild";
import {mkdir,copyFile} from "node:fs/promises";
import {resolve,join} from "node:path";
const dest=resolve(process.argv[2]||"../hosted-design-preview");await mkdir(dest,{recursive:true});
const define={__HUSH_FRIENDLY_REVIEW__:"true",__HUSH_TOPBAR_DEV__:"false",__HUSH_GROQ_REVIEW_PREVIEW__:"true",__HUSH_DEV_PROVIDER_GROUP__:"true",__HUSH_LOCAL_WHISPER_COMPANION__:"false",__HUSH_TEXT_ONLY__:"false",__HUSH_DESIGN_REVIEW__:"true","process.env.NODE_ENV":'"production"'};
const common={bundle:true,format:"esm",target:"chrome114",minify:true,define};
await build({...common,stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";
 const frame=document.getElementById("fixture");const fixtureUrl=location.origin+"/fixture.html";
 globalThis.chrome={runtime:{id:"synthetic-cloud-preview",getURL:()=>"/microphone-unavailable"},tabs:{query:async()=>[{id:1,windowId:1,url:fixtureUrl,active:true}],sendMessage:async(id,msg)=>{if(id!==1||!frame.contentWindow?.hushFixtureRequest)throw Error("Practice page is not ready.");return frame.contentWindow.hushFixtureRequest(msg);},create:async()=>{throw Error("External tabs require the installed Hush extension.");}},permissions:{request:async()=>false},scripting:{executeScript:async()=>{throw Error("No browser injection in design preview.");}}};
 const {DesignShell}=await import("./src/task/DesignShell");
 function App(){const [open,setOpen]=React.useState(true);return open?React.createElement(DesignShell,{privacyUrl:"https://github.com/lokeshpapana/hush",onClose:()=>{frame.contentWindow?.hushFixtureRequest({type:"HUSH_GUIDE_CANCEL"});setOpen(false);}}):React.createElement("button",{className:"open",onClick:()=>setOpen(true)},"Open Hush");}
 createRoot(document.getElementById("root")).render(React.createElement(App));`,resolveDir:process.cwd(),loader:"tsx"},outfile:join(dest,"main.js"),plugins:[{name:"omit-legacy-voice",setup(b){b.onResolve({filter:/(?:VoiceControl|SpeakControl)$/},()=>({path:"no-audio",namespace:"stub"}));b.onLoad({filter:/.*/,namespace:"stub"},()=>({contents:"export function VoiceControl(){return null} export function SpeakControl(){return null}",loader:"js"}));}}]});
await build({...common,define:{...define,__HUSH_SYNTHETIC_FIXTURE__:"true"},stdin:{contents:`const listeners=[];globalThis.chrome={runtime:{id:"synthetic-cloud-preview",onMessage:{addListener:fn=>listeners.push(fn)}}};
 globalThis.hushFixtureRequest=async request=>new Promise((resolve,reject)=>{let settled=false,async=false;const cb=result=>{if(!settled){settled=true;resolve(result);}};for(const fn of listeners){try{if(fn(request,{id:chrome.runtime.id},cb))async=true;}catch{reject(Error("Fixture request failed."));return;}if(settled)return;}if(!async)resolve({ok:false,error:"Unsupported fixture operation."});else setTimeout(()=>{if(!settled)reject(Error("Fixture response timed out."));},3000);});
 await import("./src/content-script.store-next");`,resolveDir:process.cwd(),loader:"ts"},outfile:join(dest,"fixture.js")});
await copyFile("dist-design-review/src/topbar.control/main.css",join(dest,"main.css"));
