"""Unwired, opt-in Groq speech preview backend. No CLI or automatic activation.

This backend is not a release or permission to transmit live microphone audio.
A future UI must independently obtain actual user consent before each session.
Only reviewText is returned; there is no command-dispatch result.
"""
from __future__ import annotations
import hashlib, hmac, http.client, io, json, math, os, re, secrets, socket, ssl, threading, time, wave
from pathlib import Path
from speech_server import Engine, MAX_PCM, PACKET_MAX, NON_SPEECH_RE, RATE, SpeechError, make_server

HOST="api.groq.com"
PATH="/openai/v1/audio/transcriptions"
MODEL="whisper-large-v3-turbo"
ROUTE="groq-whisper-preview"
CONSENT="I understand raw speech clips, including speech before the wake word, leave this computer for Groq. I verified this account is currently free; stop at limits, no paid fallback. I will review and edit transcripts before any task."
MAX_REQUESTS=10
MAX_BILLED_SECONDS=100 # Groq currently has a 10-second minimum billed clip.
MAX_ATTEST_SECONDS=900
MAX_REPLY=16384
TIMEOUT=12
class PreviewError(SpeechError): pass

def key_reference(path: Path):
    """Read only the existing config's exact Groq binding; never copy/store it."""
    def resolve():
        try:
            from dotenv.parser import parse_stream
            with path.open("r",encoding="utf-8-sig") as f:
                values=[b.value for b in parse_stream(f) if b.key=="GROQ_API_KEY" and not b.error]
            if len(values)!=1 or not isinstance(values[0],str):raise ValueError
            key=values[0].strip()
            if not valid_key(key):raise ValueError
            return key
        except Exception:raise PreviewError("Existing Groq configuration unavailable or invalid.") from None
    return resolve

def valid_key(key):
    return isinstance(key,str) and bool(re.fullmatch(r"[A-Za-z0-9_-]{16,256}",key))

class VerifiedFreeTier:
    """Operator attestation of current plan AND key identity; not an API plan check.

    Separate user consent must still occur per listening session. Counts never
    reset on Start/Stop. Creating a fresh attestation requires fresh operator
    verification. A changed remote plan cannot be detected by this class.
    """
    def __init__(self,key_fingerprint,*,free_verified,expires_at,max_requests=MAX_REQUESTS,max_billed_seconds=MAX_BILLED_SECONDS,now=time.monotonic):
        if free_verified is not True or not isinstance(key_fingerprint,str) or not re.fullmatch('[a-f0-9]{64}',key_fingerprint):raise PreviewError("Verify the exact account and free plan first.")
        if not 0<expires_at-now()<=MAX_ATTEST_SECONDS or type(max_requests) is not int or not 1<=max_requests<=MAX_REQUESTS or type(max_billed_seconds) is not int or not 10<=max_billed_seconds<=MAX_BILLED_SECONDS:raise PreviewError("Invalid or excessive preview budget.")
        self._fingerprint=key_fingerprint;self._expires_at=expires_at;self._now=now;self._max_requests=max_requests;self._max_billed=max_billed_seconds;self._count=0;self._billed=0;self._lock=threading.Lock();self._blocked=False
    def _check(self,key):
        if self._blocked or self._now()>=self._expires_at:raise PreviewError("Groq preview approval expired or was stopped by a provider error.")
        if not valid_key(key) or not hmac.compare_digest(hashlib.sha256(key.encode()).hexdigest(),self._fingerprint):raise PreviewError("Groq key changed after free-tier verification.")
        if self._count>=self._max_requests or self._billed+10>self._max_billed:raise PreviewError("Free preview budget finished. No paid fallback.")
    def check(self,key):
        with self._lock:self._check(key)
    def reserve(self,key,pcm):
        # Charge conservatively for any attempted upload, even on failure/abort.
        billed=max(10,math.ceil(len(pcm)/(RATE*2)))
        with self._lock:
            self._check(key)
            if self._billed+billed>self._max_billed:raise PreviewError("Free preview budget finished.")
            self._count+=1;self._billed+=billed
    def stop_on_error(self):
        with self._lock:self._blocked=True
    def usable(self):
        with self._lock:return not self._blocked and self._now()<self._expires_at and self._count<self._max_requests and self._billed+10<=self._max_billed
    def limits(self):
        with self._lock:return {"requestsRemaining":max(0,self._max_requests-self._count),"billedSecondsRemaining":max(0,self._max_billed-self._billed)}

def multipart(pcm):
    if not isinstance(pcm,bytes) or not RATE<=len(pcm)<=MAX_PCM or len(pcm)%2:raise PreviewError("Invalid bounded PCM clip.")
    wav=io.BytesIO()
    with wave.open(wav,'wb') as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(RATE);w.writeframes(pcm)
    data=wav.getvalue();boundary="hush-"+secrets.token_hex(24)
    while boundary.encode() in data:boundary="hush-"+secrets.token_hex(24)
    parts=[]
    for name,value in (("model",MODEL),("language","en"),("temperature","0"),("response_format","json")):
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="clip.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode()+data+b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    return b''.join(parts),f"multipart/form-data; boundary={boundary}"

class GroqTLS:
    """Single fixed TLS request, no redirect/retry, bounded response, no logs.

    Stop closes the active socket and suppresses stale results. Bytes already
    delivered to the provider cannot be withdrawn. The caller must disclose this.
    """
    def __init__(self,connection_factory=http.client.HTTPSConnection):
        self._factory=connection_factory;self._lock=threading.Lock();self._conn=None;self._socket=None
    @staticmethod
    def _close(c,sock=None):
        if c is None:return
        try:
            actual=sock if sock is not None else c.sock
            if actual is not None:actual.shutdown(socket.SHUT_RDWR)
        except (OSError,AttributeError):pass
        try:c.close()
        except OSError:pass
    def abort(self):
        with self._lock:c=self._conn;sock=self._socket
        self._close(c,sock)
    def __call__(self,key,body,ctype,cancelled):
        if cancelled():return ""
        c=self._factory(HOST,443,timeout=TIMEOUT,context=ssl.create_default_context())
        with self._lock:
            if self._conn is not None:raise PreviewError("Groq preview is already busy.")
            self._conn=c;self._socket=None
        timed_out=threading.Event()
        def deadline():
            timed_out.set()
            with self._lock:sock=self._socket if self._conn is c else None
            self._close(c,sock)
        timer=threading.Timer(TIMEOUT,deadline);timer.daemon=True;timer.start()
        try:
            if cancelled():return ""
            c.connect();c.auto_open=0 # never reconnect after cancellation/close
            with self._lock:self._socket=c.sock
            if cancelled():return ""
            if timed_out.is_set():raise PreviewError("Groq preview timed out.")
            c.request("POST",PATH,body=body,headers={"Authorization":"Bearer "+key,"Content-Type":ctype,"Accept":"application/json","Connection":"close"})
            if cancelled():return ""
            r=c.getresponse()
            if r.status!=200:raise PreviewError("Groq limit, authorization, or provider error. Preview stopped; no retry or fallback.")
            if not (r.getheader('Content-Type') or '').lower().startswith('application/json'):raise PreviewError("Invalid Groq response.")
            raw=r.read(MAX_REPLY+1)
            if timed_out.is_set():raise PreviewError("Groq preview timed out.")
            if cancelled():return ""
            if len(raw)>MAX_REPLY:raise PreviewError("Groq response too large.")
            value=json.loads(raw)
            if not isinstance(value,dict) or not isinstance(value.get('text'),str) or len(value['text'])>2000:raise PreviewError("Invalid Groq transcript response.")
            return value['text'].strip()
        except PreviewError:raise
        except Exception:raise PreviewError("Groq preview failed. No retry or fallback.") from None
        finally:
            timer.cancel()
            with self._lock:
                sock=self._socket if self._conn is c else None
                if self._conn is c:self._conn=None;self._socket=None
            self._close(c,sock)

class SileroGate:
    """Presence-only local VAD; keep original PCM, including pre-wake speech."""
    def __init__(self,model_path: Path):
        import sherpa_onnx as s
        if not model_path.is_file() or model_path.stat().st_size>1048576 or hashlib.sha256(model_path.read_bytes()).hexdigest()!="9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6":raise PreviewError("Pinned local Silero ONNX VAD required.")
        cfg=s.VadModelConfig();cfg.sample_rate=RATE;cfg.num_threads=1;cfg.silero_vad.model=str(model_path);cfg.silero_vad.threshold=.5;cfg.silero_vad.min_speech_duration=.25;cfg.silero_vad.min_silence_duration=.5
        if not cfg.validate():raise PreviewError("Invalid local VAD configuration.")
        self._vad=s.VoiceActivityDetector(cfg,buffer_size_in_seconds=16)
    def __call__(self,pcm):
        import numpy as np
        sample=np.frombuffer(pcm,dtype='<i2').astype(np.float32)/32768
        self._vad.reset()
        for i in range(0,len(sample),512):self._vad.accept_waveform(sample[i:i+512])
        self._vad.flush();speech=not self._vad.empty();self._vad.reset();return speech

class GroqPreviewEngine(Engine):
    """Same bounded packet protocol, but remote output is exclusively reviewText."""
    def __init__(self,key_ref,attestation,gate,transport,now=time.monotonic):
        self._key_ref=key_ref;self._attestation=attestation;self._gate=gate;self._transport=transport;self._capture_done=False;self._deadline=0.0
        super().__init__(self._decode,now)
    def preview_status(self):
        return {"ready":self._attestation.usable(),"engine":"Groq Whisper preview","model":MODEL,"route":ROUTE,"sampleRate":RATE,"remote":True,"reviewOnly":True,"requiresConsent":True,"consent":CONSENT,**self._attestation.limits()}
    def start_preview(self,data):
        try:consent=json.loads(data)
        except (ValueError,UnicodeError):raise PreviewError("Explicit remote speech preview consent required.") from None
        expected={"route":ROUTE,"model":MODEL,"consent":CONSENT,"freeTierConfirmed":True,"previewOnly":True}
        if not isinstance(consent,dict) or consent!=expected or consent.get('freeTierConfirmed') is not True or consent.get('previewOnly') is not True:raise PreviewError("Explicit remote speech preview consent required.")
        self._attestation.check(self._key_ref())
        sid=super().start();self._capture_done=False;self._deadline=self.now()+20
        return {"session":sid,"sampleRate":RATE,"remote":True,"reviewOnly":True,"model":MODEL}
    def check(self,sid):
        if self.active and self.now()>=self._deadline:self.stop()
        return super().check(sid)
    def start(self):
        raise PreviewError("Explicit remote speech preview consent required.")
    def stop(self):
        # Epoch invalidation happens before network close, so a late response can
        # never be delivered and the transport cannot automatically reconnect.
        super().stop();self._transport.abort()
    def _decode(self,pcm,cancelled):
        original=cancelled;deadline=self._deadline
        cancelled=lambda:original() or self.now()>=deadline
        if cancelled() or not self._gate(pcm):return ""
        if cancelled():return ""
        key=self._key_ref();self._attestation.reserve(key,pcm)
        if cancelled():return ""
        try:
            body,ctype=multipart(pcm);text=self._transport(key,body,ctype,cancelled)
            if cancelled():return ""
            if not isinstance(text,str) or len(text)>2000:raise PreviewError("Invalid Groq transcript.")
            return text
        except Exception:
            if not cancelled():self._attestation.stop_on_error()
            raise PreviewError("Groq speech preview stopped. No retry or paid fallback.") from None
    def pump(self):
        text=""
        if self.pending and self.pending.done():
            f,epoch=self.pending,self.pending_epoch;self.pending=None
            if self.active and epoch==self.epoch:
                try:text=f.result()
                except Exception:
                    self._attestation.stop_on_error();self.stop();raise PreviewError("Groq speech preview stopped. No retry or paid fallback.") from None
                if not text or NON_SPEECH_RE.fullmatch(text):text=""
                # One approved capture ends even with an empty/non-speech/VAD-rejected result.
                self._capture_done=True;self.waiting.clear()
        # Never submit another clip in the same capture, even after an empty result.
        if self._capture_done:return text
        if self.pending is None and self.waiting and self._attestation.usable():
            epoch,pcm=self.waiting.popleft();self.pending_epoch=epoch
            self.pending=self.pool.submit(self.transcribe,pcm,lambda:epoch!=self.epoch)
        return text
    def chunk(self,sid,seq,pcm):
        # As soon as the first decode is scheduled, subsequent packets only
        # poll its result. Never queue speech that could overflow/erase the first review.
        if self.pending is not None:
            if not self.check(sid) or seq!=self.seq or len(pcm)!=PACKET_MAX:raise PreviewError("Invalid or expired preview packet.")
            self.seq+=1;self.last=self.now();text=self.pump()
            r={"seq":seq,"text":"","final":False,"transcribing":self.pending is not None,"speech":False}
        else:
            r=super().chunk(sid,seq,pcm);text=r["text"];r["text"]="";r["final"]=False
        r.update(reviewOnly=True,reviewFinal=bool(text),reviewText=text,**self._attestation.limits())
        if self._capture_done or (self.pending is None and not self._attestation.usable()):
            self.stop();r.update(stopped=True,transcribing=False,speech=False)
        return r

def make_preview_server(engine,origin,pair,port=8879):
    # Deliberately separate port and remote readiness identity. No default CLI
    # or extension invokes this. Local recognizer refuses remote:true.
    return make_server(engine,lambda:None,origin,pair,port,remote_preview=True)


def main():
    """Explicit operator-only prototype launcher; never default/local fallback."""
    import argparse,sys
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--groq-preview",action="store_true")
    parser.add_argument("--managed-pair",action="store_true",help="Use a private, ephemeral origin-bound connection. No printed pairing token.")
    parser.add_argument("--confirm-free-tier",action="store_true")
    parser.add_argument("--extension-origin",required=True)
    parser.add_argument("--automl-config",required=True,type=Path)
    parser.add_argument("--verified-key-sha256",required=True,help="Digest of the exact configured key independently checked against the current free account. Never pass the key itself.")
    parser.add_argument("--vad-model",required=True,type=Path)
    parser.add_argument("--minutes",type=int,default=10)
    parser.add_argument("--max-requests",type=int,default=10)
    args=parser.parse_args()
    if not(args.groq_preview and args.confirm_free_tier and 1<=args.minutes<=15 and 1<=args.max_requests<=10 and sys.stdin.isatty()):parser.error("Explicit interactive free-tier verification required; 1–15 minutes and 1–10 requests.")
    print("This experimental preview can send raw speech including pre-wake speech to Groq. Do not start unless actual user consent for that use has been obtained. Verify that the exact configured account/key is currently Free with no paid billing, and check remaining quota. This launcher cannot perform that verification itself.")
    try:approval=input("After independently confirming those conditions, type VERIFIED FREE PREVIEW: ")
    except (EOFError,KeyboardInterrupt):return
    if approval!="VERIFIED FREE PREVIEW":parser.error("Operator confirmation missing.")
    deadline=time.monotonic()+args.minutes*60
    try:
        grant=VerifiedFreeTier(args.verified_key_sha256,free_verified=True,expires_at=deadline,max_requests=args.max_requests,max_billed_seconds=args.max_requests*10)
        ref=key_reference(args.automl_config);grant.check(ref())
        engine=GroqPreviewEngine(ref,grant,SileroGate(args.vad_model),GroqTLS())
        pair=os.environ.pop("HUSH_MANAGED_PAIR","") if args.managed_pair else secrets.token_urlsafe(18)
        if args.managed_pair and not re.fullmatch(r"[A-Za-z0-9_-]{32,128}",pair):raise PreviewError("Invalid managed connection.")
        server,lock=make_preview_server(engine,args.extension_origin,pair)
    except (PreviewError,ValueError,OSError):parser.error("Could not start authorized experimental preview; check config reference, pinned VAD, origin and budget.")
    print("Managed Groq voice connection ready. No code needed." if args.managed_pair else "Groq experimental review-only companion: 127.0.0.1:8879. Separate per-session user consent still required. No fallback. Pairing code: "+pair,flush=True)
    try:
        while time.monotonic()<deadline:
            server.handle_request()
            with lock:
                if engine.active and engine.now()-engine.last>=20:engine.stop()
    except KeyboardInterrupt:pass
    finally:
        with lock:engine.stop()
        server.server_close();engine.pool.shutdown(wait=True,cancel_futures=True)

if __name__=="__main__":main()
