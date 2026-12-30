// Explicit on-device output only: remote voices are never selected.
export type SpeechState = "idle" | "speaking";
type LocalVoice = Pick<SpeechSynthesisVoice, "localService" | "lang" | "name" | "voiceURI">;
type Utterance = Pick<SpeechSynthesisUtterance, "voice" | "lang" | "onend" | "onerror">;
type Api = { getVoices: () => LocalVoice[]; speak: (utterance: Utterance) => void; cancel: () => void };
export function localSpeech(scope = globalThis as typeof globalThis): { api: Api; create: (text: string) => Utterance } | undefined {
  if (!scope.speechSynthesis || typeof scope.SpeechSynthesisUtterance !== "function") return;
  return { api: scope.speechSynthesis as unknown as Api, create: text => new scope.SpeechSynthesisUtterance(text) };
}
/** One suspension window across several read-aloud controls, without resuming between owners. */
export class PlaybackWindow {
  private readers = new Set<symbol>();
  constructor(private readonly started: () => void, private readonly ended: () => void) {}
  begin(reader: symbol) {
    const first = this.readers.size === 0;
    this.readers.add(reader);
    if (first) this.started();
  }
  end(reader: symbol) {
    if (this.readers.delete(reader) && this.readers.size === 0) this.ended();
  }
}
let playbackOwner: SpeechOutput | undefined;
export class SpeechOutput {
  private active?: { api: Api; utterance: Utterance };
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly update: (state: SpeechState, notice: string) => void, private readonly detect = localSpeech) {}
  private release(cancelPlayback: boolean) {
    clearTimeout(this.timer);
    const old = this.active; this.active = undefined;
    if (old) { old.utterance.onend = null; old.utterance.onerror = null; }
    if (playbackOwner === this) {
      playbackOwner = undefined;
      if (old && cancelPlayback) { try { old.api.cancel(); } catch { /* already stopped */ } }
    }
  }
  stop(notice = "Reading stopped.") { this.release(true); this.update("idle", notice); }
  dispose() { this.release(true); }
  private complete(notice: string) { this.release(false); this.update("idle", notice); }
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
      // A browser has one shared synthesis queue. Stop the previous Hush owner before claiming it.
      playbackOwner?.stop("Reading stopped for a new response.");
      playbackOwner = this;
      this.active = { api: speech.api, utterance };
      utterance.onend = () => { if (this.active?.utterance === utterance) this.complete("Reading finished."); };
      utterance.onerror = () => { if (this.active?.utterance === utterance) this.complete("Local read-aloud was interrupted."); };
      this.update("speaking", "Reading this response aloud with a browser-reported local voice.");
      this.timer = setTimeout(() => this.stop("Read-aloud time limit reached."), 120_000);
      speech.api.speak(utterance);
    } catch { this.stop("Local read-aloud could not start."); }
  }
}
