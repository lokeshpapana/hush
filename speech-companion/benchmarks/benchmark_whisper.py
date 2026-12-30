import argparse, collections, json, math, pathlib, re, resource, statistics, sys, time, wave
import numpy as np
from speech_server import LocalModel, LowConfidence, NON_SPEECH_RE
from pywhispercpp.model import Model
def norm(x):return " ".join(re.sub(r"[^a-z0-9 ]","",x.lower()).split())
def wake(x):
 m=re.match(r"^(?:hey[\s,]+)?hush[\s.,:;!?—–-]+([a-z].*)$",x.strip(),re.I|re.S)
 return bool(m)
def ed(a,b):
 a=a.split();b=b.split();d=list(range(len(b)+1))
 for i,x in enumerate(a,1):
  p,d=d,[i]
  for j,y in enumerate(b,1):d.append(min(d[-1]+1,p[j]+1,p[j-1]+(x!=y)))
 return d[-1]
def cmd(x):
 x=norm(x)
 return re.sub(r"^(?:hey )?hush ","",x,count=1)
ap=argparse.ArgumentParser()
ap.add_argument("--threads",type=int,default=2);ap.add_argument("--ctx",type=int,default=0);ap.add_argument("--prompt",choices=["current","neutral","none"],default="current")
ap.add_argument("--minimum-confidence",type=float,default=.45)
ap.add_argument("--fast",action="store_true");ap.add_argument("--out",required=True);ap.add_argument("--limit",type=int);ap.add_argument("--select");args=ap.parse_args()
prompt={"current":"Hush, fill, Feedback, Subject, Full name, Email address, Phone, City, College, course, export table, summarize.","neutral":"fill, Feedback, Subject, Full name, Email address, Phone, City, College, course, export table, summarize.","none":""}[args.prompt]
opts=dict(n_threads=args.threads,language="en",print_progress=False,print_realtime=False,print_timestamps=False,no_context=True,initial_prompt=prompt,context_params={"use_gpu":False},redirect_whispercpp_logs_to=None,suppress_nst=True,vad=True,vad_model_path=str(pathlib.Path("ggml-silero-v6.2.0.bin").resolve()),audio_ctx=args.ctx)
if args.fast:
 opts.update(temperature_inc=0.,greedy={"best_of":1},no_timestamps=True)
t=time.perf_counter();model=Model(str(pathlib.Path("ggml-base.en-q5_1.bin").resolve()),**opts)
print("INIT",vars(args),round(time.perf_counter()-t,3),flush=True)
rows=json.loads(pathlib.Path("corpus.json").read_text())
if args.select:rows=[r for r in rows if r["id"] in args.select.split(",")]
if args.limit:rows=rows[:args.limit]
with open(args.out,"w") as out:
 for row in rows:
  with wave.open(row["file"],"rb") as w:
   assert w.getframerate()==16000 and w.getnchannels()==1 and w.getsampwidth()==2
   raw=w.readframes(w.getnframes()); duration=w.getnframes()/16000
  # Match companion's preroll and quiet tail; same audio for every compared variant.
  sample=np.frombuffer(bytes(8192)+raw+bytes(16384),dtype="<i2").astype(np.float32)/32768
  t=time.perf_counter();text="";warning=None;probs=[]
  try:
   parts=model.transcribe(sample,abort_callback=lambda:False,language="en",extract_probability=True)
   probs=[float(p.probability) for p in parts if np.isfinite(p.probability)]
   if any(p<args.minimum_confidence for p in probs):warning="low-confidence"
   else:text=" ".join(p.text.strip() for p in parts if p.text.strip())
   if text and NON_SPEECH_RE.fullmatch(text):text="";warning="non-speech"
  except Exception as e:warning=type(e).__name__
  elapsed=time.perf_counter()-t
  reference=row["reference"];normalized=norm(text)
  active=wake(text); expected=row["tier"]!="negative"
  result=dict(row,text=text,warning=warning,probs=probs,accepted_wake=active,expected_wake=expected,word_errors=ed(norm(reference),normalized),word_count=len(norm(reference).split()),exact=norm(reference)==normalized,command_exact=active and cmd(reference)==cmd(text),coarse_verb_exact=active and cmd(reference).split()[:1]==cmd(text).split()[:1],seconds=elapsed,audio_seconds=duration,rss_mib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024)
  out.write(json.dumps(result)+"\n");out.flush()
  print(row["id"],row["tier"],repr(text),warning,round(elapsed,3),flush=True)
