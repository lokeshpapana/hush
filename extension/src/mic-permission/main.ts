import {designReviewEdition} from "../task/textEdition";
import {enableMicrophone,microphoneMessages} from "./permission";
const button=document.getElementById("enable") as HTMLButtonElement;
const status=document.getElementById("status")!;
let closed=false;
window.addEventListener("pagehide",()=>{closed=true;});
button.addEventListener("click",async()=>{
  if(closed||document.visibilityState!=="visible"||button.disabled)return;
  button.disabled=true;
  status.textContent="Waiting for the browser microphone permission prompt…";
  const result=await enableMicrophone(
    ()=>navigator.mediaDevices.getUserMedia({audio:true,video:false}),
    ()=>!closed&&document.visibilityState==="visible");
  if(closed)return;
  status.textContent=result==="ready"?(designReviewEdition?"Microphone access confirmed; tracks stopped. Return to the practice page and reopen Hush.":"Microphone access confirmed; all tracks stopped immediately. Close this tab, return to your task page, click the Hush toolbar icon and pair local model listening again."):(microphoneMessages[result]||"Microphone permission unavailable. Check the browser and device permissions.");
  button.disabled=false;
});
