import { useEffect, useRef, useState } from "react";
import { SpeechOutput, type SpeechState } from "./speech";

export function SpeakControl({ text, disabled = false }: { text: string; disabled?: boolean }) {
  const [state, setState] = useState<SpeechState>("idle");
  const [notice, setNotice] = useState("Read aloud only on request, using a local browser voice.");
  const output = useRef<SpeechOutput | null>(null);
  useEffect(() => {
    output.current = new SpeechOutput((next, detail) => { setState(next); setNotice(detail); });
    const stopForDictation = () => output.current?.stop("Reading stopped for dictation.");
    window.addEventListener("hush-dictation-start", stopForDictation);
    return () => { window.removeEventListener("hush-dictation-start", stopForDictation); output.current?.dispose(); output.current = null; };
  }, []);
  useEffect(() => { if (disabled || state === "speaking") output.current?.stop("Reading stopped when the response changed."); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, disabled]);
  return <div className="hush-voice" aria-label="Optional local read-aloud">
    <button type="button" disabled={disabled || !text.trim()} onClick={() => { if (state === "speaking") output.current?.stop(); else { window.dispatchEvent(new Event("hush-read-aloud-start")); output.current?.read(text, navigator.language || "en-US"); } }}>
      {state === "speaking" ? "Stop reading" : "Read response aloud"}
    </button>
    <p aria-live="polite">{notice}</p>
  </div>;
}
