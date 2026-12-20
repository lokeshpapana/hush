import { useState, useEffect, useCallback } from "react";
import Header from "./components/Header";
import Footer from "./components/Footer";
import ThinkingIndicator from "./components/ThinkingIndicator";
import SuggestionCard from "./components/SuggestionCard";
import type { HushStatus, Suggestion, PageContext } from "../lib/types";

export default function App() {
  const [status, setStatus] = useState<HushStatus>("idle");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [timingMs, setTimingMs] = useState<number | null>(null);
  const [intent, setIntent] = useState<string>("");
  const [pageTitle, setPageTitle] = useState<string>("");
  const [sidecarConnected, setSidecarConnected] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [approveSafeAutofill, setApproveSafeAutofill] = useState(false);

  useEffect(() => {
    chrome.runtime.sendMessage({ type: "HUSH_GET_STATUS" }, (resp) => setSidecarConnected(resp?.connected || false));
    const listener = (msg: any) => { if (msg.type === "HUSH_STATUS") setSidecarConnected(msg.status === "connected"); };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  useEffect(() => {
    const listener = (msg: any) => {
      if (msg.type === "HUSH_RESPONSE") {
        const r = msg.response;
        setSuggestions(r.suggestions || []);
        setTimingMs(r.timingMs);
        setIntent(msg.intent);
        setStatus(r.suggestions?.length > 0 ? "done" : "error");
        if (!r.suggestions?.length) setError("No suggestions returned.");
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const handleTrigger = useCallback(() => {
    setStatus("thinking"); setError(""); setSuggestions([]);
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      if (!tab?.id) { setStatus("error"); setError("No active tab"); return; }
      const tabId = tab.id;
      const runContext = (ctx: PageContext) => {
        setPageTitle(ctx.title);
        const intents: Record<string, string> = { form: "fill_form", chat: "reply_chat", code: "explain", article: "summarize", unknown: "assist_page" };
        const intent = intents[ctx.detectedType] || "assist_page";
        chrome.runtime.sendMessage({ type: "HUSH_QUERY", intent, context: ctx }, (result) => {
          if (result?.ok && result.response) {
            setSuggestions(result.response.suggestions || []);
            setTimingMs(result.response.timingMs);
            setIntent(intent);
            setStatus(result.response.suggestions?.length > 0 ? "done" : "error");
            if (approveSafeAutofill && intent === "fill_form") {
              const safe = (result.response.suggestions || []).filter((s: Suggestion) => s.fieldType !== "needs_input");
              if (safe.length) {
                chrome.runtime.sendMessage({ type: "HUSH_AUTOFILL", suggestions: safe.map((s: Suggestion) => ({ fieldId: s.fieldId, value: s.suggestedValue })) });
              }
            }
          } else {
            setStatus("error");
            setError(result?.response?.error || "Sidecar not responding. Is hush-engine running?");
          }
        });
      };
      chrome.tabs.sendMessage(tab.id, { type: "HUSH_EXTRACT" }, (resp) => {
        chrome.runtime.lastError;
        if (resp?.ok) { runContext(resp.context); return; }
        chrome.scripting.executeScript({ target: { tabId }, files: ["src/content-script.js"] }, () => {
          if (chrome.runtime.lastError) { setStatus("error"); setError("Could not read page. Try refreshing."); return; }
          chrome.tabs.sendMessage(tabId, { type: "HUSH_EXTRACT" }, (retry) => {
            chrome.runtime.lastError;
            if (!retry?.ok) { setStatus("error"); setError("Could not read page. Try refreshing."); return; }
            runContext(retry.context);
          });
        });
      });
    });
  }, []);

  useEffect(() => { handleTrigger(); }, [handleTrigger]);

  const handleAutoFill = useCallback(() => {
    chrome.runtime.sendMessage({ type: "HUSH_AUTOFILL", suggestions: suggestions.filter(s => s.fieldType !== "needs_input").map(s => ({ fieldId: s.fieldId, value: s.suggestedValue })) }, (result) => {
      if (result?.ok) { setStatus("idle"); window.close(); }
      else setError(result?.error || "Auto-fill failed");
    });
  }, [suggestions]);

  const handleCopy = useCallback((value: string | number) => { navigator.clipboard.writeText(String(value)); }, []);
  const fillableSuggestions = suggestions.filter(s => s.fieldType !== "needs_input");

  return (
    <div className="w-80 max-h-[480px] bg-zinc-900 text-zinc-100 overflow-hidden flex flex-col animate-fade-in">
      <Header status={status} pageTitle={pageTitle} timingMs={timingMs} sidecarConnected={sidecarConnected} />
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
        {status === "idle" && (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <div className="text-4xl mb-3">🥷</div>
            <p className="text-zinc-400 text-sm mb-4">Press <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded text-xs text-zinc-300 font-mono">Ctrl+Shift+H</kbd> on any page.</p>
            <button onClick={handleTrigger} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium rounded-lg transition-colors">Activate on this page</button>
            {!sidecarConnected && <p className="mt-3 text-amber-400 text-xs">⚠ Sidecar not connected. Run <code className="bg-zinc-800 px-1 rounded">hush-engine</code> first.</p>}
          </div>
        )}
        {status === "thinking" && <ThinkingIndicator />}
        {status === "done" && (
          <>
            <div className="text-xs text-zinc-500 mb-1 flex items-center justify-between">
              <span>{intent === "fill_form" ? "Form filler" : intent === "reply_chat" ? "Chat reply" : intent === "summarize" ? "Summary" : intent === "assist_page" ? "Page assistant" : "Explanation"}</span>
              {timingMs && <span>{timingMs}ms</span>}
            </div>
            {suggestions.map((s, i) => (<SuggestionCard key={i} suggestion={s} onCopy={() => handleCopy(s.suggestedValue)} />))}
            {intent === "fill_form" && fillableSuggestions.length > 0 && (
              <>
                <label className="flex items-center gap-2 mt-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={approveSafeAutofill} onChange={e => setApproveSafeAutofill(e.target.checked)} />
                  Approve safe autofill automatically this session
                </label>
                <button onClick={handleAutoFill} className="w-full mt-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium py-2.5 px-4 rounded-lg transition-colors text-sm flex items-center justify-center gap-2"><span>⚡</span> Auto-fill safe fields ({fillableSuggestions.length})</button>
                <p className="text-[11px] text-zinc-500">Never auto-submits forms or enters OTPs.</p>
              </>
            )}
            <button onClick={handleTrigger} className="w-full mt-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 text-xs py-1.5 rounded-lg">Re-run</button>
          </>
        )}
        {status === "error" && (
          <div className="py-6 text-center">
            <div className="text-2xl mb-2">⚠️</div>
            <p className="text-red-400 text-sm">{error || "Something went wrong"}</p>
            <button onClick={handleTrigger} className="mt-3 px-4 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-sm rounded-lg">Try again</button>
          </div>
        )}
      </div>
      <Footer sidecarConnected={sidecarConnected} />
    </div>
  );
}
