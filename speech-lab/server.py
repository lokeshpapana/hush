"""Opt-in loopback-only Vosk ASR review server; no provider, files or audio retention."""
import argparse, ctypes, json, secrets, threading, time, re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from vosk import Model, KaldiRecognizer, SetLogLevel

MAX_CHUNK=16384
LOCK=threading.RLock()
SetLogLevel(-1)

def available_mib():
    if __import__('os').name!='nt': return None
    class Mem(ctypes.Structure):
        _fields_=[('length',ctypes.c_ulong),('load',ctypes.c_ulong)]+[(n,ctypes.c_ulonglong) for n in ('total','avail','page','apage','virt','avirt','ext')]
    m=Mem();m.length=ctypes.sizeof(m)
    return ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)) and m.avail//1048576 or None

class Engine:
    def __init__(self, model_path, min_free=650):
        self.path=Path(model_path);self.model=None;self.rec=None;self.sid='';self.seq=0
        self.last=time.monotonic();self.min_free=min_free
    def start(self):
        self.stop(False)
        if self.model is None:
            free=available_mib()
            if free is not None and free<self.min_free: raise RuntimeError(f'Only {free} MiB RAM free. Close another app or tab before loading speech model.')
            self.model=Model(str(self.path))
        self.rec=KaldiRecognizer(self.model,16000);self.sid=secrets.token_urlsafe(24);self.seq=0;self.last=time.monotonic()
        return self.sid
    def accepts(self, sid):
        return bool(sid and self.sid and secrets.compare_digest(sid,self.sid) and self.rec is not None and time.monotonic()-self.last<20)
    def chunk(self, sid, seq, data):
        if not self.accepts(sid): raise ValueError('Session expired; start listening again.')
        if seq!=self.seq or len(data)<2 or len(data)>MAX_CHUNK or len(data)%2: raise ValueError('Invalid audio packet sequence or size.')
        self.seq+=1;self.last=time.monotonic()
        complete=self.rec.AcceptWaveform(data)
        result=json.loads(self.rec.Result() if complete else self.rec.PartialResult())
        return {'final':bool(complete),'text':str(result.get('text' if complete else 'partial',''))[:2000], 'seq':seq}
    def stop(self, final=False):
        response=''
        if final and self.rec is not None: response=str(json.loads(self.rec.FinalResult()).get('text',''))[:2000]
        self.rec=None;self.sid='';self.seq=0;self.last=time.monotonic()
        return response

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--root',required=True);parser.add_argument('--model',required=True)
    parser.add_argument('--port',type=int,default=8878);parser.add_argument('--ttl',type=int,default=1800)
    args=parser.parse_args();root=Path(args.root).resolve();engine=Engine(args.model)
    assert (root/'index.html').is_file() and engine.path.is_dir()
    origin=f'http://127.0.0.1:{args.port}';host=f'127.0.0.1:{args.port}';token=secrets.token_urlsafe(32)
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self,*a,**kw): super().__init__(*a,directory=str(root),**kw)
        def end_headers(self):
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; form-action 'none'; object-src 'none'; base-uri 'none'")
            self.send_header('X-Content-Type-Options','nosniff');super().end_headers()
        def log_message(self,*a): pass  # Never log transcripts/audio or authentication values.
        def reply(self, status, payload):
            raw=json.dumps(payload).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
        def allowed(self):
            return self.headers.get('Host')==host
        def do_GET(self):
            if not self.allowed(): self.reply(403,{'error':'Unexpected host'});return
            if self.path=='/stt/status':
                self.reply(200,{'ready':True,'engine':'Vosk offline','sampleRate':16000,'token':token});return
            path=urlsplit(self.path).path
            if path.endswith('/') and path!='/': self.reply(404,{'error':'File not found'});return
            if path=='/': self.path='/index.html'
            target=Path(self.translate_path(self.path)).resolve()
            if not target.is_relative_to(root) or not target.is_file(): self.reply(404,{'error':'File not found'});return
            super().do_GET()
        def do_POST(self):
            if (not self.allowed() or self.headers.get('Origin')!=origin or not secrets.compare_digest(self.headers.get('X-Hush-Token',''),token)):
                self.reply(403,{'error':'Local origin and session token required'});return
            try:
                count=int(self.headers.get('Content-Length','0'))
                if count<0 or count>MAX_CHUNK: self.reply(413,{'error':'Audio packet too large'});return
                data=self.rfile.read(count)
                with LOCK:
                    if self.path=='/stt/start':
                        if data: raise ValueError('Unexpected start payload')
                        result={'session':engine.start(),'sampleRate':16000}
                    elif self.path=='/stt/chunk':
                        if self.headers.get('Content-Type')!='application/octet-stream': raise ValueError('Raw PCM required')
                        result=engine.chunk(self.headers.get('X-Hush-Session',''),int(self.headers.get('X-Hush-Sequence','-1')),data)
                    elif self.path in ('/stt/stop','/stt/abort'):
                        if engine.accepts(self.headers.get('X-Hush-Session','')): result={'text':engine.stop(self.path.endswith('/stop'))}
                        elif self.path=='/stt/stop': raise ValueError('Speech session expired; finalization failed.')
                        else: result={'text':''}
                    else: self.reply(404,{'error':'Not found'});return
                self.reply(200,result)
            except (ValueError,RuntimeError) as e: self.reply(409,{'error':str(e)})
            except Exception: self.reply(500,{'error':'Local speech engine failed. No cloud fallback.'})
    server=ThreadingHTTPServer(('127.0.0.1',args.port),Handler);server.timeout=1
    deadline=time.monotonic()+args.ttl
    print(f'Local Hush speech preview: {origin}',flush=True)
    try:
        while time.monotonic()<deadline:
            server.handle_request()
            with LOCK:
                if engine.rec is not None and time.monotonic()-engine.last>20:engine.stop(False)
                if engine.model is not None and engine.rec is None and time.monotonic()-engine.last>60:engine.model=None
    finally:
        with LOCK: engine.stop(False);engine.model=None
        server.server_close()
if __name__=='__main__': main()
