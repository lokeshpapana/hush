"""Optional candidate evaluation. No command execution or speech capture."""
import argparse,json,pathlib,re,resource,time,wave
import numpy as np,sherpa_onnx as s
def norm(x):return " ".join(re.sub(r"[^a-z0-9 ]","",x.lower()).split())
def wake(x):return bool(re.match(r"^(?:hey[\s,]+)?hush[\s.,:;!?—–-]+([a-z].*)$",x.strip(),re.I|re.S))
def ed(a,b):
 a=a.split();b=b.split();d=list(range(len(b)+1))
 for i,x in enumerate(a,1):
  p,d=d,[i]
  for j,y in enumerate(b,1):d.append(min(d[-1]+1,p[j]+1,p[j-1]+(x!=y)))
 return d[-1]
def cmd(x):return re.sub(r"^(?:hey )?hush ","",norm(x),count=1)
ap=argparse.ArgumentParser();ap.add_argument("--out",required=True);ap.add_argument("--select");ap.add_argument("--matched-dir",type=pathlib.Path);ap.add_argument("--threads",type=int,default=2)
args=ap.parse_args();base=pathlib.Path("sherpa-onnx-moonshine-base-en-quantized-2026-02-27")
t=time.perf_counter()
r=s.OfflineRecognizer.from_moonshine_v2(encoder=str(base/"encoder_model.ort"),decoder=str(base/"decoder_model_merged.ort"),tokens=str(base/"tokens.txt"),num_threads=args.threads,decoding_method="greedy_search",provider="cpu")
cfg=s.VadModelConfig();cfg.sample_rate=16000;cfg.num_threads=1;cfg.silero_vad.model="silero_vad.onnx";cfg.silero_vad.threshold=.5;cfg.silero_vad.min_speech_duration=.25;cfg.silero_vad.min_silence_duration=.5
assert cfg.validate()
vad=s.VoiceActivityDetector(cfg,buffer_size_in_seconds=16)
print("INIT",s.__version__,vars(args),round(time.perf_counter()-t,3),flush=True)
rows=json.loads(pathlib.Path("corpus.json").read_text())
if args.matched_dir:
 root=args.matched_dir
 for fn,ref,voice in [("fixture-awb.wav","Hush fill Feedback with nice design","awb"),("fixture-subject.wav","Hush fill Subject with Review Notes","synthetic")]:
  rows.append(dict(id=fn,tier="tier1",reference=ref,voice=voice,file=str(root/fn),noise=False))

if args.select:rows=[r for r in rows if r["id"] in args.select.split(",")]
with open(args.out,"w") as out:
 for row in rows:
  with wave.open(row["file"],"rb") as w:
   assert w.getframerate()==16000 and w.getnchannels()==1 and w.getsampwidth()==2
   raw=w.readframes(w.getnframes());duration=len(raw)/32000
  sample=np.frombuffer(bytes(8192)+raw+bytes(16384),dtype="<i2").astype(np.float32)/32768
  t=time.perf_counter();vad.reset()
  for start in range(0,len(sample),512):vad.accept_waveform(sample[start:start+512])
  vad.flush();speech=not vad.empty()
  vad_s=time.perf_counter()-t;text="";warning=None
  if speech:
   stream=r.create_stream();stream.accept_waveform(16000,sample);r.decode_stream(stream);text=stream.result.text.strip()
  else:warning="vad-no-speech"
  elapsed=time.perf_counter()-t;ref=row["reference"];active=wake(text)
  # Moonshine v2 route offers no calibrated confidence matching the Whisper safety gate.
  # These are transcript-only benchmark results, never an action decision.
  result=dict(row,text=text,warning=warning,probs=[],accepted_wake=active,expected_wake=row["tier"]!="negative",word_errors=ed(norm(ref),norm(text)),word_count=len(norm(ref).split()),exact=norm(ref)==norm(text),command_exact=active and cmd(ref)==cmd(text),coarse_verb_exact=active and cmd(ref).split()[:1]==cmd(text).split()[:1],seconds=elapsed,vad_seconds=vad_s,asr_seconds=elapsed-vad_s,audio_seconds=duration,rss_mib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,confidence_scope="unavailable; review-only")
  out.write(json.dumps(result)+"\n");out.flush();print(row["id"],row["tier"],repr(text),warning,round(elapsed,3),flush=True)
