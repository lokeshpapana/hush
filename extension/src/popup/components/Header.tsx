import type { HushStatus } from "../../lib/types";

interface Props { status: HushStatus; pageTitle: string; timingMs: number | null; sidecarConnected: boolean; }

export default function Header({ status, pageTitle, timingMs, sidecarConnected }: Props) {
  const dot = () => {
    if (!sidecarConnected) return "bg-amber-400";
    switch (status) { case "idle": return "bg-emerald-400"; case "thinking": return "bg-amber-400 animate-pulse"; case "done": return "bg-emerald-400"; case "error": return "bg-red-400"; default: return "bg-zinc-600"; }
  };
  const text = () => {
    if (!sidecarConnected) return "Engine offline";
    switch (status) { case "idle": return "Ready"; case "thinking": return `Thinking${timingMs ? ' · '+timingMs+'ms' : ''}`; case "done": return `Done · ${timingMs}ms`; case "error": return "Error"; default: return "Disconnected"; }
  };
  return (
    <div className="flex items-center justify-between px-3 py-2.5 border-b border-zinc-800 shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-lg select-none">🥷</span>
        <div className="min-w-0"><h1 className="text-sm font-semibold text-zinc-100">Hush</h1>{pageTitle && <p className="text-[11px] text-zinc-500 truncate max-w-[200px]">{pageTitle}</p>}</div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0"><div className={`w-2 h-2 rounded-full ${dot()}`} /><span className="text-[11px] text-zinc-500">{text()}</span></div>
    </div>
  );
}
