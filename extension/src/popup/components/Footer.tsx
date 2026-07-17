interface Props { sidecarConnected: boolean; }

export default function Footer({ sidecarConnected }: Props) {
  return (
    <div className="px-3 py-2 border-t border-zinc-800 shrink-0 flex items-center justify-between text-[10px]">
      <div className="flex items-center gap-1.5"><div className={`w-1.5 h-1.5 rounded-full ${sidecarConnected?"bg-emerald-400":"bg-amber-400"}`} /><span className="text-zinc-500">{sidecarConnected?"Engine running · localhost:9137":"Engine offline"}</span></div>
      <div className="flex items-center gap-1 text-emerald-500"><span>🔒</span><span>0 network calls</span></div>
    </div>
  );
}
