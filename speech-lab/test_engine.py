import pathlib, sys, wave, json, time
from server import Engine
model, *fixtures = sys.argv[1:]
engine = Engine(model); t=time.monotonic(); sid=engine.start(); load=time.monotonic()-t
received=[];seq=0;t=time.monotonic()
for name in fixtures:
    with wave.open(name,'rb') as f:
        assert (f.getframerate(),f.getnchannels(),f.getsampwidth())==(16000,1,2)
        while data:=f.readframes(4096):
            out=engine.chunk(sid,seq,data);seq+=1
            if out['final'] and out['text']: received.append(out['text'])
        try: engine.chunk(sid,seq+1,b'\0\0')
        except ValueError: pass
        else: raise AssertionError('Nonsequential packet accepted')
    assert engine.accepts(sid)
last=engine.stop(True)
if last: received.append(last)
assert not engine.accepts(sid)
assert received==['hush fill feedback with nice design','hush fill subject with review notes'], received
try: engine.chunk(sid,seq,b'\0\0')
except ValueError: pass
else: raise AssertionError('Expired audio accepted')
print(json.dumps({'recognized':received,'load_seconds':round(load,2),'processing_seconds':round(time.monotonic()-t,2),'no_stale_audio':True}))
