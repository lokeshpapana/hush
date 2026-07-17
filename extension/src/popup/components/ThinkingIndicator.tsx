export default function ThinkingIndicator() {
  return (
    <div className="flex flex-col items-center justify-center py-12 animate-fade-in">
      <div className="flex items-center gap-1.5 mb-4">
        <div className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce" style={{animationDelay:"0ms"}} />
        <div className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce" style={{animationDelay:"150ms"}} />
        <div className="w-2 h-2 bg-emerald-400 rounded-full animate-bounce" style={{animationDelay:"300ms"}} />
      </div>
      <div className="text-center space-y-1"><p className="text-sm text-zinc-300 font-medium">Reading the page...</p><p className="text-xs text-zinc-500 max-w-[220px] leading-relaxed">Extracting content and running on-device AI. Nothing leaves your machine.</p></div>
      <div className="mt-4 w-48 h-1 bg-zinc-800 rounded-full overflow-hidden"><div className="h-full bg-emerald-600 rounded-full animate-pulse" style={{width:"60%"}} /></div>
    </div>
  );
}
