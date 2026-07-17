import type { Suggestion } from "../../lib/types";
import { useState } from "react";

interface Props { suggestion: Suggestion; onCopy: () => void; }

export default function SuggestionCard({ suggestion, onCopy }: Props) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => { onCopy(); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  const confColor = () => { switch (suggestion.confidence) { case "high": return "bg-emerald-500"; case "medium": return "bg-amber-500"; default: return "bg-zinc-500"; } };

  if (suggestion.fieldType === "rating" && typeof suggestion.suggestedValue === "number") {
    return (
      <div className="bg-zinc-800/50 border border-zinc-700/50 rounded-lg p-2.5 animate-slide-up">
        <div className="flex items-center justify-between mb-1.5"><span className="text-[11px] text-zinc-400 truncate max-w-[180px]">{suggestion.fieldLabel}</span><button onClick={handleCopy} className="text-[11px] text-zinc-500 hover:text-zinc-300">{copied ? "Copied" : "Copy"}</button></div>
        <div className="flex items-center gap-1">{Array.from({length:5},(_,i)=>(<span key={i} className={`text-base ${i<(suggestion.suggestedValue as number)?"text-amber-400":"text-zinc-700"}`}>★</span>))}<span className="ml-2 text-xs text-zinc-500">{suggestion.suggestedValue}/5</span></div>
        <div className={`mt-1.5 h-0.5 rounded w-full ${confColor()} opacity-30`} />
      </div>
    );
  }

  return (
    <div className="bg-zinc-800/50 border border-zinc-700/50 rounded-lg p-2.5 animate-slide-up">
      <div className="flex items-center justify-between mb-1"><span className="text-[11px] text-zinc-400 truncate max-w-[180px]">{suggestion.fieldLabel}</span><button onClick={handleCopy} className="text-[11px] text-zinc-500 hover:text-zinc-300">{copied ? "Copied ✓" : "Copy"}</button></div>
      <p className="text-[13px] text-zinc-200 leading-relaxed">{typeof suggestion.suggestedValue==="string"?suggestion.suggestedValue:String(suggestion.suggestedValue)}</p>
      <div className={`mt-1.5 h-0.5 rounded w-full ${confColor()} opacity-30`} />
    </div>
  );
}
