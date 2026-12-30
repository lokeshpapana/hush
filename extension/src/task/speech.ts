// Explicit on-device output only: remote voices are never selected.
export type SpeechState = "idle" | "speaking";
type LocalVoice = Pick<SpeechSynthesisVoice, "localService" | "lang" | "name" | "voiceURI">;
type Utterance = Pick<SpeechSynthesisUtterance, "voice" | "lang" | "onend" | "onerror">;
type Api = { getVoices: () => LocalVoice[]; speak: (utterance: Utterance) => void; cancel: () => void };
export function localSpeech(scope = globalThis as typeof globalThis): { api: Api; create: (text: string) => Utterance } | undefined {
  if (!scope.speechSynthesis || typeof scope.SpeechSynthesisUtterance !== "function") return;
  return { api: scope.speechSynthesis as unknown as Api, create: text => new scope.SpeechSynthesisUtterance(text) };
}
export class SpeechOutput {
  private active?: { api: Api; utterance: Utterance };
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly update: (state: SpeechState, notice: string) => void, private readonly detect = localSpeech) {}
  stop(notice = "Reading stopped.") { clearTimeout(this.timer); const old = this.active; this.active = undefined; if (old) { old.utterance.onend = null; old.utterance.onerror = null; try { old.api.cancel(); } catch { /* already stopped */ } } this.update("idle", notice); }
  dispose() { clearTimeout(this.timer); const old = this.active; this.active = undefined; if (old) { old.utterance.onend = null; old.utterance.onerror = null; try { old.api.cancel(); } catch { /* already stopped */ } } }
  read(text: string, language: string, preferredVoice?: string) {
    if (this.active) return;
    if (!text.trim() || Array.from(text).length > 2000) return this.update("idle", "Choose a response of 2,000 characters or less to read aloud.");
    try {
      const speech = this.detect();
      if (!speech) return this.update("idle", "Local read-aloud is unavailable in this browser.");
      const voices = speech.api.getVoices().filter(v => v.localService === true);
      const voice = preferredVoice ? voices.find(v=>v.voiceURI===preferredVoice) : (voices.find(v => v.lang.toLowerCase() === language.toLowerCase()) || voices.find(v => v.lang.split("-")[0].toLowerCase() === language.split("-")[0].toLowerCase()));
      if (!voice) return this.update("idle", "No matching on-device voice is available. Try again after a local voice is installed, or read the response. No online voice fallback.");
      const utterance = speech.create(text);
      utterance.voice = voice as SpeechSynthesisVoice;
      utterance.lang = voice.lang;
      if (utterance.voice?.localService !== true) return this.update("idle", "Could not assign an on-device voice.");
      this.active = { api: speech.api, utterance };
      utterance.onend = () => { if (this.active?.utterance === utterance) this.stop("Reading finished."); };
      utterance.onerror = () => { if (this.active?.utterance === utterance) this.stop("Local read-aloud was interrupted."); };
      this.update("speaking", "Reading this response aloud with a browser-reported local voice.");
      this.timer = setTimeout(() => this.stop("Read-aloud time limit reached."), 120_000);
      speech.api.speak(utterance);
    } catch { this.stop("Local read-aloud could not start."); }
  }
}
