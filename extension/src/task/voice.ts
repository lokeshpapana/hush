// Browser-local speech recognition only. No audio upload, storage or provider fallback.
type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  processLocally: boolean; lang: string; continuous: boolean; interimResults: boolean;
  onaudiostart: (() => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
type RecognitionConstructor = { new(): Recognition; available?: (options: { langs: string[]; processLocally: true }) => Promise<string>; install?: (options:{langs:string[];processLocally:true})=>Promise<boolean> };
export type VoiceState = "idle" | "checking" | "listening" | "finishing";
type Update = (state: VoiceState, notice: string, preview?: string) => void;
export function localRecognizer(scope: object = globalThis): RecognitionConstructor | undefined {
  const browser = scope as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return [browser.SpeechRecognition, browser.webkitSpeechRecognition].find(ctor => typeof ctor?.available === "function" && "processLocally" in ctor.prototype);
}
export class VoiceInput {
  private attempt = 0;
  private recognizer: Recognition | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private state: VoiceState = "idle";
  constructor(private readonly update: Update, private readonly transcript: (text: string) => void,
    private readonly detect = localRecognizer, private readonly deadlineMs = 15_000) {}
  private report(state: VoiceState, notice: string, preview = "") { this.state = state; this.update(state, notice, preview); }
  private reset() {
    this.attempt++;
    clearTimeout(this.timer);
    const r = this.recognizer;
    this.recognizer = undefined;
    if (r) { r.onaudiostart = null; r.onresult = null; r.onerror = null; r.onend = null; try { r.abort(); } catch { /* already closed */ } }
  }
  cancel(notice = "Dictation cancelled. Type your task instead.") { this.reset(); this.report("idle", notice); }
  dispose() { this.reset(); }
  async start(lang: string) {
    if (this.state !== "idle") return;
    const token = ++this.attempt;
    const Ctor = this.detect();
    if (!Ctor?.available) return this.report("idle", "On-device dictation is not supported here. Type your task instead.");
    this.report("checking", "Checking the browser's local speech language pack…");
    this.timer = setTimeout(() => { if (this.attempt === token) this.cancel("Local speech check timed out. Type your task instead."); }, 5000);
    try {
      if (await Ctor.available({ langs: [lang], processLocally: true }) !== "available") {
        if (this.attempt === token) this.cancel("Local speech language pack unavailable. Install it in your browser if supported, or type your task. No cloud fallback.");
        return;
      }
      if (this.attempt !== token) return;
      clearTimeout(this.timer);
      const r = new Ctor();
      this.recognizer = r;
      if (!("processLocally" in r)) throw new Error("Local speech unavailable");
      r.processLocally = true;
      if (r.processLocally !== true) throw new Error("Local speech unavailable");
      r.lang = lang; r.continuous = false; r.interimResults = true;
      let finalText = "";
      const active = () => { if (this.attempt !== token || this.state === "finishing") return; clearTimeout(this.timer); this.report("listening", "Microphone active. Speak now; stop to review.", finalText.trim()); this.timer = setTimeout(() => this.stop(), this.deadlineMs); };
      r.onaudiostart = active;
      r.onresult = e => {
        if (this.attempt !== token) return;
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript + " ";
          else interim += e.results[i][0].transcript + " ";
        }
        if (this.state === "checking") active();
        if (this.state === "listening") this.report("listening", "Speech detected. Stop to review.", Array.from((finalText+interim).trim()).slice(0,2000).join(""));
      };
      r.onerror = () => { if (this.attempt === token) this.cancel("Local dictation was not available or microphone access was denied. Type your task instead."); };
      r.onend = () => {
        if (this.attempt !== token) return;
        const text = finalText.trim();
        this.reset();
        if (!text || Array.from(text).length > 2000) return this.report("idle", "No usable bounded transcript. Try a shorter dictation or type.");
        this.transcript(text); // Only populates editable task text; never executes a task.
        this.report("idle", "Transcript ready. Review or edit it, then choose Do task.");
      };
      this.report("checking", "Waiting for browser microphone access…");
      this.timer = setTimeout(() => this.cancel("Microphone did not start. Check browser permission and language support."),10000);
      r.start();
    } catch { if (this.attempt === token) this.cancel("Could not start on-device dictation. Type your task instead."); }
  }
  stop() {
    if (this.state !== "listening" || !this.recognizer) return;
    clearTimeout(this.timer);
    this.report("finishing", "Finishing local transcript…");
    this.timer = setTimeout(() => this.cancel("No transcript received. Type your task instead."), 3000);
    try { this.recognizer.stop(); } catch { this.cancel("Could not finish dictation. Type your task instead."); }
  }
}

/** Explicit, temporary in-popup listening. Never invokes a task; buffers final text until stop. */
export class ListeningSession {
  private generation = 0;
  private recognition?: Recognition;
  private rearmTimer?: ReturnType<typeof setTimeout>;
  private maxTimer?: ReturnType<typeof setTimeout>;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private finishTimer?: ReturnType<typeof setTimeout>;
  private startTimer?: ReturnType<typeof setTimeout>;
  private state: VoiceState = "idle";
  private finalText = "";
  private lang = "";
  private stopReason = "";
  private handsfree = false;
  private pausedForSpeech = false;
  private utteranceTimer?: ReturnType<typeof setTimeout>;
  private utterance = "";
  constructor(private readonly update: Update, private readonly transcript: (text: string) => void,
    private readonly detect = localRecognizer, private readonly maxMs = 900_000, private readonly idleMs = 300_000,
    private readonly rearmMs = 250, private readonly command?: (text:string)=>void, private readonly commandPauseMs=1000) {}
  private report(state: VoiceState, notice: string, preview = "") { this.state = state; this.update(state, notice, preview); }
  private release() {
    const r = this.recognition; this.recognition = undefined;
    if (r) { r.onaudiostart = null; r.onresult = null; r.onerror = null; r.onend = null; try { r.abort(); } catch { /* already ended */ } }
  }
  private reset() {
    this.generation++;
    clearTimeout(this.rearmTimer); clearTimeout(this.maxTimer); clearTimeout(this.idleTimer); clearTimeout(this.finishTimer); clearTimeout(this.startTimer); clearTimeout(this.utteranceTimer);
    this.release();
    this.finalText = ""; this.utterance="";this.handsfree=false;this.pausedForSpeech=false; this.state = "idle"; this.stopReason = "";
  }
  private finish() {
    const text = this.finalText.trim();
    const reason = this.stopReason;
    this.reset();
    if (!text) return this.report("idle", (reason ? reason + " " : "") + "No local transcript captured.");
    this.transcript(text);
    this.report("idle", (reason ? reason + " " : "") + "Transcript ready. Review or edit it, then choose Do task.");
  }
  cancel(notice = "Listening session cancelled. No transcript applied.") {
    this.reset(); this.report("idle", notice);
  }
  dispose() { this.reset(); }
  private refreshIdle() {
    clearTimeout(this.idleTimer);
    if(this.handsfree)return;
    this.idleTimer = setTimeout(() => this.stop("Session ended after 5 minutes without final speech."), this.idleMs);
  }
  async start(lang: string, handsfree=false) {
    if (this.state !== "idle") return;
    this.handsfree=handsfree&&!!this.command;
    this.lang = lang;
    const token = ++this.generation;
    this.report("checking", "Checking the local speech language pack for this session…");
    if(!this.handsfree)this.maxTimer = setTimeout(() => this.stop("Session reached its 15-minute limit."), this.maxMs);
    this.refreshIdle();
    await this.arm(token);
  }
  private isActive(token: number) { return token === this.generation && !this.pausedForSpeech && this.state !== "finishing" && this.state !== "idle"; }
  private dispatchUtterance(){
    if(!this.handsfree||this.pausedForSpeech||this.state==="idle"||this.state==="finishing")return;
    const spoken=this.utterance.trim();this.utterance="";
    const command=/^hush[\s,:-]+(.+)$/is.exec(spoken)?.[1]?.trim();
    if(!command){this.report(this.state,"Listening. Begin a command with Hush.",spoken);return;}
    if(Array.from(command).length>2000){this.report(this.state,"Command was too long. Say a shorter instruction.");return;}
    this.command?.(command);
    this.report(this.state,"Command queued. Still listening for the next Hush command.",spoken);
  }
  suspendForSpeech():boolean{
    if(!this.handsfree||this.state==="idle"||this.state==="finishing")return false;
    if(this.pausedForSpeech)return true;
    this.pausedForSpeech=true;this.generation++;clearTimeout(this.rearmTimer);clearTimeout(this.startTimer);clearTimeout(this.utteranceTimer);this.utterance="";
    this.release();this.report("checking","Speaking reply · microphone paused to prevent echo.");
    return true;
  }
  resumeAfterSpeech(){
    if(!this.handsfree||!this.pausedForSpeech||this.state==="idle")return;
    this.pausedForSpeech=false;this.report("checking","Reply finished · reconnecting microphone…");void this.arm(this.generation);
  }
  private async arm(token: number) {
    if (!this.isActive(token)) return;
    try {
      const Ctor = this.detect();
      if (!Ctor?.available) {
        if(token===this.generation)this.cancel("This browser does not support on-device speech recognition. No online fallback.");
        return;
      }
      if (await Ctor.available({ langs: [this.lang], processLocally: true }) !== "available") {
        if (token === this.generation) this.cancel("Local speech language pack unavailable. Install the language pack in a supported browser, or type instead. No online fallback.");
        return;
      }
      if (!this.isActive(token)) return;
      const r = new Ctor();
      this.recognition = r;
      if (!("processLocally" in r)) throw new Error("Local speech unavailable");
      r.processLocally = true; r.continuous = true; r.interimResults = true; r.lang = this.lang;
      if (r.processLocally !== true || r.continuous !== true) throw new Error("Continuous local speech unavailable");
      const active = () => {
        if (token !== this.generation || this.recognition !== r || this.state === "finishing") return;
        clearTimeout(this.startTimer);
        this.report("listening",this.handsfree?"Microphone active. Say Hush followed by a task.":"Microphone active. Speak now; stop to review.",this.handsfree?this.utterance:this.finalText);
      };
      r.onaudiostart = active;
      r.onresult = e => {
        if (token !== this.generation || this.recognition !== r) return;
        if (this.state === "checking") active();
        if(this.handsfree){
          let interim="", final="";
          for(let i=e.resultIndex;i<e.results.length;i++){const part=e.results[i][0].transcript.trim();if(e.results[i].isFinal)final+=" "+part;else interim+=" "+part;}
          if(final.trim()){
            this.utterance=(this.utterance+" "+final.trim()).trim();
            if(Array.from(this.utterance).length>2000){this.utterance="";clearTimeout(this.utteranceTimer);this.report("listening","Command was too long. Say a shorter instruction.");return;}
          }
          clearTimeout(this.utteranceTimer);
          if(this.utterance&&(!interim.trim()))this.utteranceTimer=setTimeout(()=>this.dispatchUtterance(),this.commandPauseMs);
          this.report("listening","Heard speech · say Hush before a task.",Array.from((this.utterance+" "+interim).trim()).slice(0,2000).join(""));
          return;
        }
        let received = false, interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) {
          const segment = e.results[i][0].transcript.trim();
          if (!segment) continue;
          received = true;
          const combined = (this.finalText + " " + segment).trim();
          const points = Array.from(combined);
          if (points.length >= 2000) {
            // Never truncate a word into a different command: retain only whole prior segments.
            if (points.length === 2000) this.finalText = combined;
            this.stopReason = "Session ended at its transcript length limit.";
            this.finish();
            return;
          }
          this.finalText = combined;
        } else interim += e.results[i][0].transcript + " ";
        if (this.state !== "finishing") {
          if(received) this.refreshIdle();
          this.report("listening", "Speech detected. Stop to review.", Array.from((this.finalText+" "+interim).trim()).slice(0,2000).join(""));
        }
      };
      r.onerror = event => {
        if (token !== this.generation || this.recognition !== r) return;
        // A natural no-speech pause is re-armed on normal end, but only until idle/max timeout.
        if (event.error === "no-speech" && this.state !== "finishing") return;
        this.cancel("Local listening ended because of a microphone or recognition error. No online fallback.");
      };
      r.onend = () => {
        if (token !== this.generation || this.recognition !== r) return;
        clearTimeout(this.startTimer); this.release();
        if (this.state === "finishing") return this.finish();
        // The browser may close a continuous recognizer after a pause. Re-check local support and
        // re-arm only within the same explicitly started, visible, bounded session.
        this.report("checking", "Microphone paused · reconnecting…", this.handsfree?this.utterance:this.finalText);
        this.rearmTimer = setTimeout(() => { void this.arm(token); }, this.rearmMs);
      };
      this.report("checking","Waiting for browser microphone access…",this.handsfree?this.utterance:this.finalText);
      this.startTimer=setTimeout(()=>{if(token===this.generation&&this.recognition===r)this.cancel("Microphone did not start. Check browser permission and language support.");},10000);
      r.start();
    } catch {
      if (token === this.generation) this.cancel("Could not start continuous on-device listening. No online fallback.");
    }
  }
  stop(reason = "Listening session stopped.") {
    if (this.state === "idle" || this.state === "finishing") return;
    if(this.handsfree){this.cancel(reason+" Microphone off; uncompleted speech discarded.");return;}
    this.stopReason = reason;
    clearTimeout(this.rearmTimer); clearTimeout(this.maxTimer); clearTimeout(this.idleTimer); clearTimeout(this.startTimer);
    const r = this.recognition;
    if (!r) return this.finish();
    this.report("finishing", "Finishing local transcript…");
    this.finishTimer = setTimeout(() => this.finish(), 3000);
    try { r.stop(); } catch { this.finish(); }
  }
}
