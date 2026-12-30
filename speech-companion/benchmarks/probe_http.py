"""Actual loopback HTTP entry point; all fixtures synthetic. Does not access a mic."""
import argparse, json, threading, time, urllib.request, urllib.error, wave, struct, pathlib, resource
from speech_server import Engine, LocalModel, make_server, PACKET_MAX
parser=argparse.ArgumentParser();parser.add_argument("--matched-dir",type=pathlib.Path);args=parser.parse_args();root=args.matched_dir
O="chrome-extension://"+"a"*32;P="synthetic-fixture-pair"
model=LocalModel(pathlib.Path("ggml-base.en-q5_1.bin").resolve(),500,pathlib.Path("ggml-silero-v6.2.0.bin").resolve())
decodes=[]
def transcribe(pcm,cancelled):
 start=time.perf_counter();rec={"start":start,"pcm_ms":len(pcm)/32,"text":None};decodes.append(rec)
 try:
  rec["text"]=model(pcm,cancelled);return rec["text"]
 except Exception as e:rec["error"]=type(e).__name__;raise
 finally:rec["end"]=time.perf_counter();rec["decode_ms"]=round((rec["end"]-start)*1000,1)
engine=Engine(transcribe);server,_=make_server(engine,model.load,O,P,0)
thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
url=f"http://127.0.0.1:{server.server_port}"
def req(path,body=b"",extra=None):
 headers={"Origin":O,"X-Hush-Pairing":P};headers.update(extra or {})
 request=urllib.request.Request(url+path,data=body,headers=headers)
 with urllib.request.urlopen(request,timeout=30) as r:return json.loads(r.read())
fixtures=[
((root/"fixture-awb.wav") if root else pathlib.Path("corpus/clip01.wav"),"Hush fill Feedback with nice design"),
((root/"fixture-subject.wav") if root else pathlib.Path("corpus/clip02.wav"),"Hush fill Subject with Review Notes"),
(pathlib.Path("corpus/clip31.wav"),"Please fill Feedback with nice design"),
(pathlib.Path("corpus/noise01.wav"),"Hush fill Feedback with nice design + 10dB noise"),
(pathlib.Path("corpus/noise_only.wav"),"noise only"),
]
try:
 for file,ref in fixtures:
  with wave.open(str(file),"rb") as w:
   assert w.getframerate()==16000 and w.getnchannels()==1 and w.getsampwidth()==2
   raw=w.readframes(w.getnframes())
  duration=len(raw)/32000;t=time.perf_counter();start=req("/stt/start");start_ms=round((time.perf_counter()-t)*1000,1);sid=start["session"]
  pcm=bytes(PACKET_MAX)+raw
  pcm+=bytes(-len(pcm)%PACKET_MAX)
  n=len(pcm)//PACKET_MAX;seq=0;ts=time.perf_counter();before=len(decodes);first_final=None;events=[]
  # Drive actual 4096-sample packets at 16kHz, then quiet packets to poll result.
  while seq<n+80:
   at=ts+(seq+1)*.256
   time.sleep(max(0,at-time.perf_counter()))
   block=pcm[seq*PACKET_MAX:(seq+1)*PACKET_MAX] if seq<n else bytes(PACKET_MAX)
   res=req("/stt/chunk",block,{"X-Hush-Session":sid,"X-Hush-Sequence":str(seq),"Content-Type":"application/octet-stream"})
   if res["final"] or res.get("warning"):
    event={"seq":seq,"text":res["text"],"final":res["final"],"warning":res.get("warning"),"wall_after_file_ms":round((time.perf_counter()-ts-.256-duration)*1000,1)}
    events.append(event)
    if res["final"] and first_final is None:first_final=event["wall_after_file_ms"]
   seq+=1
   if seq>=n+5 and not res["speech"] and not res["transcribing"]:break
  req("/stt/stop",extra={"X-Hush-Session":sid})
  out={"file":str(file).split("/")[-1],"reference":ref,"model_init_or_start_ms":start_ms,"duration_s":duration,"packets":seq,"first_partial":None,"first_final_after_file_ms":first_final,"events":events,"decodes":[{k:v for k,v in d.items() if k not in ("start","end")} for d in decodes[before:]],"rss_mib":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024}
  print(json.dumps(out),flush=True)
finally:
 engine.stop();server.shutdown();server.server_close();engine.pool.shutdown(wait=True,cancel_futures=True)
