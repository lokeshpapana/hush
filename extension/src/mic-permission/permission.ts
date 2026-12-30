/** Deliberate permission-only test. No recording, PCM, persistence or network. */
export function microphoneFailure(error:unknown):string{
  const name=error&&typeof error==="object"&&"name" in error?String(error.name):"";
  if(["NotAllowedError","PermissionDeniedError","SecurityError"].includes(name))return "mic-denied";
  if(["NotFoundError","DevicesNotFoundError"].includes(name))return "mic-missing";
  if(["NotReadableError","TrackStartError","AbortError"].includes(name))return "mic-busy";
  if(["OverconstrainedError","ConstraintNotSatisfiedError"].includes(name))return "mic-constraints";
  if(["TypeError","NotSupportedError","InvalidStateError"].includes(name))return "mic-unavailable";
  return "mic-error";
}
export const microphoneMessages:Record<string,string>={
  "mic-denied":"Microphone permission was denied or the side panel could not display the prompt. Open Enable microphone in the setup panel, allow access, then reactivate Hush.",
  "mic-missing":"No microphone device was found. Connect or select a microphone in browser/device settings.",
  "mic-busy":"The microphone is unavailable or busy. Check Windows microphone privacy and other applications.",
  "mic-constraints":"The browser could not satisfy the microphone's mono audio constraints.",
  "mic-unavailable":"Microphone API or active browser document is unavailable. Open Enable microphone in the setup panel.",
  "mic-error":"Microphone request failed. Open Enable microphone and check browser/device permissions.",
};
export async function enableMicrophone(getMedia:()=>Promise<MediaStream>,stillVisible:()=>boolean=()=>true):Promise<string>{
  if(!stillVisible())return "mic-unavailable";
  try{
    const stream=await getMedia();
    try{return stillVisible()&&stream.getAudioTracks().length>0?"ready":"mic-unavailable";}
    finally{for(const track of stream.getTracks())try{track.stop();}catch{/* already stopped */}}
  }catch(error){return microphoneFailure(error);}
}
