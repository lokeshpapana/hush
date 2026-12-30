"""Optional Hush local speech companion. No network calls or microphone access."""
from __future__ import annotations
import argparse, collections, concurrent.futures, hmac, json, math, os, re, secrets, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import array
RATE=16000
PACKET_MAX=8192
MAX_PCM=RATE*2*8
MAX_WAITING=3
NON_SPEECH_RE=re.compile(r"^\s*(?:\[(?:BLANK_AUDIO|SOUND|MUSIC|NOISE|SILENCE|INAUDIBLE|APPLAUSE)\]|\((?:BLANK_AUDIO|SOUND|MUSIC|NOISE|SILENCE|INAUDIBLE|APPLAUSE)\))\s*[.!]?\s*$",re.IGNORECASE)
ORIGIN_RE=re.compile(r"(?:chrome-extension://[a-p]{32}|moz-extension://[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\Z")
class SpeechError(RuntimeError): pass
class LowConfidence(SpeechError): pass
class Engine:
    def __init__(self,transcribe,now=time.monotonic):
        self.transcribe=transcribe;self.now=now;self.pool=concurrent.futures.ThreadPoolExecutor(1)
        self.epoch=0;self.active=False;self.pending=None;self.reset()
    def reset(self):
        self.sid="";self.seq=0;self.last=self.now();self.voiced=False;self.quiet=0
        self.noise=140.;self.buf=bytearray();self.pre=collections.deque(maxlen=2);self.discarding=False
        self.waiting=collections.deque();self.error=None;self.failures=0;self.warning="";self.voiced_blocks=0
    def stop(self):
        self.active=False;self.epoch+=1
        if self.pending:self.pending.cancel()
        self.pending=None;self.reset()
    def start(self):
        self.stop();self.active=True;self.sid=secrets.token_urlsafe(24);return self.sid
    def check(self,sid):
        return self.active and self.now()-self.last<20 and hmac.compare_digest(sid,self.sid)
    def queue(self):
        if self.voiced_blocks<2 or len(self.buf)<RATE:return
        if len(self.waiting)>=MAX_WAITING:raise SpeechError("Speech queue full. Stop and try again.")
        self.waiting.append((self.epoch,bytes(self.buf)))
    def pump(self):
        text=""
        if self.pending and self.pending.done():
            f,epoch=self.pending,self.pending_epoch;self.pending=None
            if self.active and epoch==self.epoch:
                try:
                    text=f.result();self.failures=0
                    if len(text)>2000:
                        text="";self.warning="Speech transcript too long. Still listening; repeat a shorter command."
                    elif not text or NON_SPEECH_RE.fullmatch(text):
                        text="";self.noise=min(500.,max(self.noise,160.)*1.12)
                except LowConfidence:
                    self.warning="Speech confidence was low. Still listening; please repeat."
                except Exception:
                    self.failures+=1
                    if self.failures>=3:raise SpeechError("Three local decoder errors; restart listening.") from None
                    self.warning="Speech could not be decoded. Still listening; repeat your command."
        if self.pending is None and self.waiting:
            epoch,pcm=self.waiting.popleft();self.pending_epoch=epoch
            self.pending=self.pool.submit(self.transcribe,pcm,lambda:epoch!=self.epoch)
        return text
    def chunk(self,sid,seq,pcm):
        if not self.check(sid):raise SpeechError("Speech session expired")
        if seq!=self.seq or len(pcm)!=PACKET_MAX:raise SpeechError("Invalid speech packet")
        self.seq+=1;self.last=self.now()
        samples=array.array("h",pcm)
        rms=math.sqrt(sum(v*v for v in samples)/len(samples))
        threshold=max(230,min(1250,self.noise*2.2));speech=rms>=threshold
        if self.discarding:
            # A time cap must not turn an incomplete spoken value into a final
            # command. Ignore the rest of that utterance until an actual pause.
            self.quiet=0 if speech else self.quiet+1
            if self.quiet>=2:
                self.discarding=False;self.quiet=0;self.pre.append(pcm)
        else:
            if speech:self.voiced_blocks+=1
            if not self.voiced:
                if speech:self.voiced=True;self.buf.extend(b"".join(self.pre));self.pre.clear();self.buf.extend(pcm);self.quiet=0
                else:self.noise=.94*self.noise+.06*rms;self.pre.append(pcm)
            else:
                self.quiet=0 if speech else self.quiet+1
                if len(self.buf)+len(pcm)>MAX_PCM:
                    self.warning="Speech exceeded the time limit. Nothing was submitted for this phrase; repeat a shorter command."
                    self.buf.clear();self.voiced=False;self.voiced_blocks=0;self.pre.clear()
                    self.discarding=self.quiet<2;self.quiet=self.quiet if self.discarding else 0
                else:
                    self.buf.extend(pcm)
                    if self.quiet>=2:
                        self.queue();self.buf.clear();self.voiced=False;self.quiet=0;self.voiced_blocks=0
        final=self.pump()
        result={"final":bool(final),"text":final,"seq":seq,"transcribing":bool(self.pending or self.waiting),"speech":self.voiced or self.discarding}
        if self.warning:result["warning"]=self.warning;self.warning=""
        return result

def free_mib():
    import psutil
    return psutil.virtual_memory().available//1048576

def check_segment_confidence(parts):
    """Do not dispatch non-empty decoded text with an unavailable score."""
    for part in parts:
        try:
            confidence=float(part.probability)
        except (TypeError, ValueError, OverflowError):
            confidence=float("nan")
        if math.isfinite(confidence):
            if confidence<.45 or confidence>1:raise LowConfidence("Low or invalid confidence")
        elif part.text.strip():
            raise LowConfidence("Speech confidence unavailable")

class LocalModel:
    def __init__(self,path,min_ram,vad_path):
        self.path=path;self.min_ram=min_ram;self.vad_path=vad_path;self.model=None
    def load(self):
        if self.model is not None:return
        if free_mib()<self.min_ram:raise SpeechError("Insufficient free RAM for the local model.")
        from pywhispercpp.model import Model
        self.model=Model(str(self.path),n_threads=2,language="en",print_progress=False,print_realtime=False,print_timestamps=False,no_context=True,initial_prompt="Hush, fill, Feedback, Subject, Full name, Email address, Phone, City, College, course, export table, summarize.",context_params={"use_gpu":False},redirect_whispercpp_logs_to=None,suppress_nst=True,vad=True,vad_model_path=str(self.vad_path))
    def __call__(self,pcm,cancelled):
        if self.model is None or cancelled():return ""
        import numpy as np
        samples=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768
        parts=self.model.transcribe(samples,abort_callback=cancelled,language="en",extract_probability=True)
        if cancelled():return ""
        check_segment_confidence(parts)
        return " ".join(p.text.strip() for p in parts if p.text.strip())

def make_server(engine,load,origin,pair,port=8878,*,remote_preview=False):
    if not ORIGIN_RE.fullmatch(origin):raise ValueError("Pin a single valid Chromium or Firefox extension origin.")
    lock=threading.Lock();attempts=collections.deque()
    def status():
        return engine.preview_status() if remote_preview else {"ready":True,"engine":"Whisper base offline","sampleRate":RATE,"remote":False}
    class Handler(BaseHTTPRequestHandler):
        server_version="HushSpeech/1"
        def log_message(self,*a):pass
        def reply(self,status,payload=None):
            raw=json.dumps(payload).encode() if payload is not None else b""
            self.send_response(status);self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(raw)));self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            if self.same_origin():
                self.send_header("Access-Control-Allow-Origin",origin)
                self.send_header("Vary","Origin")
                self.send_header("Access-Control-Allow-Methods","GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers","Content-Type, X-Hush-Pairing, X-Hush-Session, X-Hush-Sequence")
                self.send_header("Access-Control-Max-Age","120")
                if self.headers.get("Access-Control-Request-Private-Network")=="true":self.send_header("Access-Control-Allow-Private-Network","true")
            self.end_headers()
            if raw:self.wfile.write(raw)
        def same_origin(self):
            return self.headers.get("Host")==f"127.0.0.1:{self.server.server_port}" and self.headers.get("Origin")==origin
        def auth(self):
            if not self.same_origin():self.reply(403,{"error":"Pinned local extension origin required."});return False
            if not hmac.compare_digest(self.headers.get("X-Hush-Pairing",""),pair):
                now=time.monotonic()
                with lock:
                    while attempts and now-attempts[0]>60:attempts.popleft()
                    if len(attempts)>=10:self.reply(429,{"error":"Pairing rate limit. Wait one minute."});return False
                    attempts.append(now)
                self.reply(403,{"error":"Pairing required."});return False
            return True
        def do_OPTIONS(self):
            if not self.same_origin():self.reply(403);return
            if self.headers.get("Access-Control-Request-Method") not in ("GET","POST"):self.reply(403);return
            if urlsplit(self.path).path not in ("/stt/status","/stt/start","/stt/chunk","/stt/stop","/stt/abort"):self.reply(404);return
            self.reply(204)
        def do_GET(self):
            if not self.auth():return
            if urlsplit(self.path).path!="/stt/status":self.reply(404);return
            self.reply(200,status())
        def do_POST(self):
            if not self.auth():return
            try:
                path=urlsplit(self.path).path
                count=int(self.headers.get("Content-Length","0"))
                if count<0 or count>PACKET_MAX:self.reply(413,{"error":"Audio packet too large"});return
                self.connection.settimeout(3)
                data=self.rfile.read(count)
                if len(data)!=count:raise SpeechError("Incomplete speech packet")
                with lock:
                    if path=="/stt/status":
                        if data:raise SpeechError("Unexpected status data")
                        result=status()
                    elif path=="/stt/start":
                        if engine.active and engine.now()-engine.last<20:raise SpeechError("Another speech session is active. Stop it first.")
                        if remote_preview:
                            if self.headers.get("Content-Type")!="application/json":raise SpeechError("Explicit remote preview consent required.")
                            result=engine.start_preview(data)
                        else:
                            if data:raise SpeechError("Unexpected start data")
                            load()
                            result={"session":engine.start(),"sampleRate":RATE}
                    elif path=="/stt/chunk":
                        if self.headers.get("Content-Type")!="application/octet-stream":raise SpeechError("PCM required")
                        if not engine.check(self.headers.get("X-Hush-Session","")):raise SpeechError("Speech session expired")
                        try:result=engine.chunk(self.headers.get("X-Hush-Session",""),int(self.headers.get("X-Hush-Sequence","-1")),data)
                        except (SpeechError,ValueError):
                            engine.stop();raise
                    elif path in ("/stt/abort","/stt/stop"):
                        if data:raise SpeechError("Unexpected stop data")
                        if engine.check(self.headers.get("X-Hush-Session","")):engine.stop()
                        result={"text":""}
                    else:self.reply(404);return
                self.reply(200,result)
            except (ValueError,SpeechError) as e:self.reply(409,{"error":str(e)})
            except Exception:self.reply(500,{"error":"Local companion error. No fallback."})
    server=ThreadingHTTPServer(("127.0.0.1",port),Handler)
    server.daemon_threads=True;server.timeout=.75
    return server,lock

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--extension-origin",required=True)
    ap.add_argument("--model",required=True,type=Path);ap.add_argument("--vad-model",type=Path);ap.add_argument("--min-free-mib",type=int,default=500)
    ap.add_argument("--minutes",type=int,default=60)
    ap.add_argument("--managed-pair",action="store_true",help="Private review setup passes ephemeral token in environment; never print the token.")
    args=ap.parse_args()
    if args.min_free_mib<300 or not 1<=args.minutes<=120:ap.error("RAM floor ≥300 MiB; lifetime 1–120 minutes.")
    if not args.model.is_file():ap.error("Specify a local GGML Whisper Base model file.")
    vad_path=args.vad_model or args.model.parent/"ggml-silero-v6.2.0.bin"
    if not vad_path.is_file():ap.error("Local Silero VAD model required for background noise rejection; supply --vad-model or place it beside Whisper Base.")
    if free_mib()<args.min_free_mib:ap.error("Insufficient free RAM. Close unrelated apps yourself or try later.")
    pair=os.environ.pop("HUSH_MANAGED_PAIR","") if args.managed_pair else secrets.token_urlsafe(18)
    if args.managed_pair and not re.fullmatch(r"[A-Za-z0-9_-]{32,128}",pair):ap.error("Managed connection is invalid.")
    model=LocalModel(args.model,args.min_free_mib,vad_path);engine=Engine(model)
    server,lock=make_server(engine,model.load,args.extension_origin,pair)
    print("Hush local speech companion (no internet).\nPinned extension: "+args.extension_origin,flush=True)
    if args.managed_pair:print("Managed voice connection ready. No code needed.",flush=True)
    else:print("Pairing code (enter in extension settings, not in chat): "+pair,flush=True)
    deadline=time.monotonic()+args.minutes*60
    try:
        while time.monotonic()<deadline:
            server.handle_request()
            with lock:
                if engine.active and engine.now()-engine.last>=20:engine.stop()
            if free_mib()<150:
                print("Stopping: critically low system RAM.",flush=True);break
    except KeyboardInterrupt:pass
    finally:
        with lock:engine.stop()
        server.server_close();engine.pool.shutdown(wait=True,cancel_futures=True)
if __name__=="__main__":main()
