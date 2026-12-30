/** Optional paired two-app Windows launcher. No arbitrary paths or model-driven execution. */
export type NativeApp = "calculator"|"notepad";
export const nativeAppLabels:Record<NativeApp,string>={calculator:"Calculator",notepad:"Notepad"};
export type AppApproval={app:NativeApp;pairingCode:string;confirmed:true;localOnly:true};
export type AppReceipt={app:NativeApp;status:"launch_requested";pid:number};
type Scope={assertLive:()=>void;signal:AbortSignal;assertBeforeSend?:()=>Promise<void>};
const valid=(a:unknown):a is NativeApp=>a==="calculator"||a==="notepad";
function record(x:unknown):Record<string,unknown>|null{return x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;}
export function validateAppApproval(a:AppApproval){
  if(!a||!valid(a.app)||a.confirmed!==true||a.localOnly!==true||!(/^[A-Za-z0-9_-]{16,128}$/).test(a.pairingCode))throw Error("Approve the exact local app and enter the temporary pairing code.");
}
export function openNativeApp(approval:AppApproval,scope:Scope):Promise<AppReceipt>{
  validateAppApproval(approval);scope.assertLive();if(scope.signal.aborted)throw Error("App launch cancelled.");
  const a={app:approval.app,pairingCode:approval.pairingCode};
  return new Promise((resolve,reject)=>{
    const socket=new WebSocket("ws://127.0.0.1:9138");let ended=false,sent=false,checking=false;
    let timer:ReturnType<typeof setTimeout>;
    const done=(err?:Error,result?:AppReceipt)=>{if(ended)return;ended=true;clearTimeout(timer);scope.signal.removeEventListener("abort",abort);socket.onopen=null;socket.onmessage=null;socket.onerror=null;socket.onclose=null;try{socket.close();}catch{/* closed */}if(result)resolve(result);else reject(err??Error("No app launch receipt."));};
    const abort=()=>done(Error(sent?"App request cancelled after send; the app may have opened.":"App launch cancelled before send."));
    scope.signal.addEventListener("abort",abort,{once:true});timer=setTimeout(()=>done(Error(sent?"No confirmed launch receipt; check whether the app opened.":"Native launcher timed out.")),12000);
    if(scope.signal.aborted){abort();return;}
    socket.onopen=()=>{try{scope.assertLive();socket.send(JSON.stringify({type:"hello",version:1}));}catch{done(Error("App launch activation ended."));}};
    socket.onerror=()=>done(Error(sent?"No confirmed app launch receipt; check your desktop.":"Optional local Windows launcher unavailable or disconnected."));
    socket.onclose=()=>done(Error(sent?"Disconnected before launch receipt; check your desktop.":"Optional local Windows launcher is disabled or unavailable."));
    socket.onmessage=async e=>{
      try{
        scope.assertLive();
        if(typeof e.data!=="string"||e.data.length>32768)throw Error("Invalid native launcher message.");
        const d=record(JSON.parse(e.data));if(!d)throw Error("Invalid native launcher message.");
        if(!sent){
          if(checking)throw Error("Unexpected native launcher message before approval.");checking=true;
          const cap=record(d.nativeApps);
          if(d.type!=="hello"||d.version!==1||d.ready!==true||d.requiresConsent!==true||d.requiresPairing!==true||!cap||
             cap.localOnly!==true||cap.requiresConsent!==true||cap.requiresPairing!==true||cap.maxLaunchesPerMinute!==2||
             !Array.isArray(cap.apps)||cap.apps.length<1||cap.apps.length>2||!cap.apps.every(valid)||new Set(cap.apps).size!==cap.apps.length||!cap.apps.includes(a.app))
             throw Error("Optional paired Windows launcher is not enabled for that app. No launch requested.");
          if(scope.assertBeforeSend)await scope.assertBeforeSend();
          if(ended||scope.signal.aborted)return;
          scope.assertLive();sent=true;
          socket.send(JSON.stringify({type:"open_app",version:1,app:a.app,pairingCode:a.pairingCode,consent:{confirmed:true,app:a.app,localOnly:true}}));return;
        }
        if(d.ok!==true||d.app!==a.app||d.status!=="launch_requested"||!Number.isInteger(d.pid)||Number(d.pid)<=0)throw Error("No valid Windows app launch receipt; check your desktop.");
        done(undefined,{app:a.app,status:"launch_requested",pid:Number(d.pid)});
      }catch(e){done(e instanceof Error?e:Error("Invalid native launcher response."));}
    };
  });
}
