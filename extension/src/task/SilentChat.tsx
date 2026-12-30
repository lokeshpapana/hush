import { useEffect, useRef, useState, type FormEvent } from "react";
import { prepareChat, sendChat, type ChatTurn } from "./chat";
import { providerLabel, resolveProviderRoutes } from "./model";
import {friendlyReviewEdition,managedPair} from "./managedConnection";
import {friendlyLocalReply} from "./friendlyChat";

export function SilentChat({onBusyChange, compact=false}: {onBusyChange?: (busy:boolean)=>void; compact?:boolean} = {}) {
  const [input,setInput]=useState("");
  const [history,setHistory]=useState<{who:string;text:string}[]>([]);
  const [pending,setPending]=useState<ChatTurn|null>(null);
  const [code,setCode]=useState("");
  const [notice,setNotice]=useState(compact?"Text only.":"Text-only chat. No browser actions, page access, voice or audio.");
  const [busy,setBusy]=useState(false);
  const alive=useRef(false);
  const inFlight=useRef(false);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  function error(e:unknown) { if(alive.current)setNotice(e instanceof Error ? e.message : "Chat generation failed. No browser action occurred."); }
  async function run(turn:ChatTurn,pairingCode?:string) {
    const result=await sendChat(turn,pairingCode);
    if(!alive.current)return;
    setHistory(old=>[...old.slice(-10),{who:"You",text:turn.text},{who:"Hush",text:result.text}]);
    setInput("");
    setNotice(`Text-only response via ${providerLabel(result.engine.provider)}. ${result.attemptedProviders?.length ? "Attempted: "+result.attemptedProviders.map(r=>providerLabel(r.provider)).join(" → ")+". " : ""}No browser action occurred.`);
  }
  async function submit(event:FormEvent) {
    event.preventDefault();
    if(inFlight.current || pending || !input.trim())return;
    const local=friendlyReviewEdition?friendlyLocalReply(input):null;
    if(local){setHistory(old=>[...old.slice(-10),{who:"You",text:input.trim()},{who:"Hush",text:local}]);setInput("");setNotice("Text only.");return;}
    inFlight.current=true;setBusy(true);onBusyChange?.(true);
    try {
      const turn=await prepareChat(input);
      if(!alive.current)return;
      if(turn.engine.requiresConsent) {
        setPending(turn);
        setNotice("Review the exact message and approve its provider. Nothing has been sent to the provider.");
      } else await run(turn);
    } catch(e){error(e);}
    finally{inFlight.current=false;if(alive.current){setBusy(false);onBusyChange?.(false);}}
  }
  async function approve() {
    if(inFlight.current || !pending || (!friendlyReviewEdition&&!code.trim()))return;
    const turn=pending;setPending(null);inFlight.current=true;setBusy(true);onBusyChange?.(true);
    try{const token=friendlyReviewEdition?await managedPair("action"):code;if(alive.current)await run(turn,token);}catch(e){error(e);}
    finally{inFlight.current=false;if(alive.current){setBusy(false);onBusyChange?.(false);}}
  }
  return <section className="hush-task-panel" aria-label="Silent chat">
    {!compact && <header><span className="hush-task-eyebrow">SILENT CHAT · TEXT ONLY</span><h1>Chat without actions</h1><p>Chat requires an available optional engine. Tasks remain free without one. This mode cannot inspect pages, edit fields, export files, or speak/listen.</p></header>}
    <div aria-label="Chat history">{history.map((entry,index)=><div className="hush-task-card" key={index}><strong>{entry.who}</strong><pre className="hush-task-output">{entry.text}</pre></div>)}</div>
    <form className="hush-task-form" onSubmit={e=>void submit(e)}>
      <label htmlFor="hush-chat-message">Message</label>
      <textarea id="hush-chat-message" rows={compact?1:3}  value={input} onChange={e=>setInput(e.target.value)} disabled={busy||!!pending} placeholder="Ask a question or discuss an idea."/>
      <button type="submit" className="hush-task-primary" disabled={busy||!!pending||!input.trim()}>{busy?"Working…":"Send chat message"}</button>
    </form>
    {pending&&<div className="hush-task-card" aria-label="Chat provider approval">
      <h2>Approve this message?</h2><p>{providerLabel(pending.engine.provider)} · {pending.engine.model} · {pending.engine.local?"loopback provider":"external provider; text leaves this device"}. Quotas or charges may apply. No page context or earlier chat turns are sent.</p>
      {pending.engine.routes && <><p>Review every exact destination; approved fallbacks may receive this same message only for temporary failures. Use free-only configured accounts.</p><ol>{resolveProviderRoutes(pending.engine.routes,pending.text).map(r=><li key={r.provider}>{providerLabel(r.provider)} · {r.model}</li>)}</ol></>}
      <pre className="hush-task-output">{pending.text}</pre>
      {!friendlyReviewEdition&&<><label htmlFor="hush-chat-pairing">Temporary local pairing code</label>
      <input id="hush-chat-pairing" type="password" className="hush-task-pairing" autoComplete="off" maxLength={128} value={code} onChange={e=>setCode(e.target.value)}/></>}
      <button type="button" className="hush-task-primary" disabled={(!friendlyReviewEdition&&!code.trim())||busy} onClick={()=>void approve()}>{friendlyReviewEdition?"Send message":"Approve message only"}</button>
      <button type="button" onClick={()=>{setPending(null);setNotice("Cancelled. No chat text was sent to the provider.");}}>Cancel</button>
    </div>}
    <p role="status" className="hush-task-notice">{notice}</p>
    {!compact && <footer>History is temporary to this popup view. Each message is independent; repeat relevant context if needed. AI answers may be inaccurate. Switch to Tasks if you want a separately reviewed browser action.</footer>}
  </section>;
}
