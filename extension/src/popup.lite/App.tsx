import "../task/dev-shell.css";
import { TaskShell } from "../task/TaskPanel";
import { useState, useEffect, useCallback } from "react";

type Suggestion = { fieldLabel: string; fieldType: string; fieldId: string; suggestedValue: string | number };
type Status = "idle" | "thinking" | "done" | "error" | "consent";

function LegacyApp() {
  const [status, setStatus] = useState<Status>("idle");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [timing, setTiming] = useState<number | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [needsConsent, setNeedsConsent] = useState(false);

  useEffect(() => {
    chrome.runtime.sendMessage({ type: "HUSH_STATUS" }, (r) => {
      if (chrome.runtime.lastError) { setConnected(false); return; }
      setConnected(Boolean(r?.connected));
    });
    const l = (m: any) => { if (m.type === "HUSH_STATUS") setConnected(m.status === "connected"); };
    chrome.runtime.onMessage.addListener(l);
    return () => chrome.runtime.onMessage.removeListener(l);
  }, []);

  useEffect(() => {
    const l = (m: any) => {
      if (m.type === "HUSH_RESPONSE") {
        const r = m.response;
        if (r.needsConsent) {
          setNeedsConsent(true);
          setStatus("consent");
          return;
        }
        setSuggestions(r.suggestions || []);
        setTiming(r.timingMs);
        setStatus(r.suggestions?.length ? "done" : "error");
        if (!r.suggestions?.length) setError("No suggestions. Is sidecar running?");
      }
    };
    chrome.runtime.onMessage.addListener(l);
    return () => chrome.runtime.onMessage.removeListener(l);
  }, []);

  const run = useCallback(() => {
    setStatus("thinking"); setError(""); setSuggestions([]); setNeedsConsent(false);
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      if (!tab?.id) { setStatus("error"); setError("No active tab"); return; }
      const tid = tab.id;
      const go = (ctx: any) => {
        const intents: Record<string, string> = { form: "fill_form", chat: "reply_chat", code: "explain", article: "summarize", unknown: "summarize" };
        chrome.runtime.sendMessage({ type: "HUSH_QUERY", intent: intents[ctx.detectedType] || "summarize", context: ctx }, (res) => {
          if (chrome.runtime.lastError) { setStatus("error"); setError(chrome.runtime.lastError.message || "Extension connection failed"); return; }
          if (res?.response?.needsConsent) { setNeedsConsent(true); setStatus("consent"); return; }
          if (res?.ok && res.response) {
            setSuggestions(res.response.suggestions || []);
            setTiming(res.response.timingMs);
            setStatus(res.response.suggestions?.length ? "done" : "error");
            if (!res.response.suggestions?.length) setError("No suggestions");
          } else { setStatus("error"); setError(res?.response?.error || "Sidecar offline?"); }
        });
      };
      chrome.tabs.sendMessage(tid, { type: "HUSH_EXTRACT" }, (r) => {
        const extractError = chrome.runtime.lastError;
        if (!extractError && r?.ok) { go(r.context); return; }
        if (!extractError && r?.error) { setStatus("error"); setError(r.error); return; }
        chrome.scripting.executeScript({ target: { tabId: tid }, files: ["src/content-script.js"] }, () => {
          if (chrome.runtime.lastError) { setStatus("error"); setError("Cannot read this page: " + chrome.runtime.lastError.message); return; }
          chrome.tabs.sendMessage(tid, { type: "HUSH_EXTRACT" }, (r2) => {
            if (chrome.runtime.lastError || !r2?.ok) { setStatus("error"); setError(r2?.error || "Cannot read page"); return; }
            go(r2.context);
          });
        });
      });
    });
  }, []);

  const grantConsent = () => {
    chrome.runtime.sendMessage({ type: "HUSH_CONSENT", granted: true }, () => {
      setNeedsConsent(false);
      run();
    });
  };

  const denyConsent = () => {
    setNeedsConsent(false);
    setStatus("error");
    setError("Consent denied. Use local model (run_lite.bat) for zero-cloud mode.");
  };

  useEffect(() => { run(); }, [run]);

  const copy = (v: string | number) => navigator.clipboard.writeText(String(v));

  if (status === "idle") return (
    <div className="box"><div className="icon">H</div><p className="hint">Press <kbd>Ctrl+Shift+H</kbd></p>
      {!connected && <p className="warn">⚠ Sidecar offline. Run <code>run_lite.bat</code> or <code>run_cloud.bat</code></p>}
      <button onClick={run} className="btn">Run</button></div>
  );

  if (status === "thinking") return (
    <div className="box"><div className="spinner"><span></span><span></span><span></span></div>
      <p>Reading page…</p><p className="hint">Preparing a response</p></div>
  );

  if (status === "consent") return (
    <div className="box">
      <p className="warn">☁ Cloud mode requires consent</p>
      <p className="hint">Page content (redacted) will be sent to your configured API.<br />PII is stripped locally, but context leaves your device.</p>
      <div style={{display:"flex",gap:"8px",marginTop:"8px"}}>
        <button onClick={grantConsent} className="btn" style={{flex:1}}>Allow This Session</button>
        <button onClick={denyConsent} className="btn sec" style={{flex:1}}>Use Local Instead</button>
      </div>
    </div>
  );

  if (status === "error") return (
    <div className="box"><p className="err">⚠ {error}</p><button onClick={run} className="btn">Retry</button></div>
  );

  return (
    <div className="box">
      <div className="head"><span>{suggestions.length} suggestion{suggestions.length!==1?"s":""}</span>
        {timing && <span className="time">{timing}ms</span>}</div>
      {suggestions.map((s, i) => (
        <div key={i} className="card">
          <div className="lbl">{s.fieldLabel}</div>
          <div className={s.fieldType === "rating" ? "stars" : "val"}>
            {s.fieldType === "rating" ? "★".repeat(Number(s.suggestedValue)) + "☆".repeat(5 - Number(s.suggestedValue))
              : String(s.suggestedValue).slice(0, 200)}
          </div>
          <button onClick={() => copy(s.suggestedValue)} className="cpy">Copy</button>
        </div>
      ))}
      <button onClick={run} className="btn sec">Again</button>
    </div>
  );
}
export default function App() { return <TaskShell legacy={<LegacyApp />} />; }
