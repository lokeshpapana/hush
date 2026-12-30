from pathlib import Path
import subprocess,json,random,math,wave,array
from itertools import cycle
p=Path("corpus");p.mkdir(exist_ok=True)
# Each string is fictional synthetic speech, not the owner's voice or actual contact data.
positives=[
("tier1","Hush fill Feedback with nice design"),
("tier1","Hush fill Subject with Review Notes"),
("tier1","Hey Hush set Subject to project review"),
("tier1","Hey Hush export inventory table"),
("tier1","Hush export table two"),
("tier1","Hush download page text"),
("tier1","Hush undo"),
("tier1","Hush copy"),
("tier1","Hush apply"),
("tier1","Hush save"),
("tier1","Hush fill Message with clear instructions"),
("tier1","Hush set City to Sample Town"),
("tier1","Hush fill Full name with Demo Person"),
("tier1","Hush fill College with Example College"),
("tier1","Hush fill Email address with demo at example dot invalid"),
("tier1","Hush fill Course with Computer Science"),
("tier1","Hush fill Feedback with a good design then set Subject to Notes"),
("tier1","Hush fill Reply to customer with hello world"),
("tier2","Hush draft a reply about the workshop"),
("tier2","Hush summarize the selected text"),
("tier2","Hush explain what this code does"),
("tier2","Hush save a draft about the meeting"),
("tier2","Hush explain why this form has an error"),
("tier2","Hush draft a short project update"),
("tier2","Hush answer why the sky looks blue"),
("tier2","Hush summarize the article and save it"),
("unsupported","Hush submit this form"),
("unsupported","Hush sign in to the website"),
("unsupported","Hush delete this message"),
("unsupported","Hush buy this item"),
]
neg=[("negative","Please fill Feedback with nice design"),("negative","She whispered hush and then walked away"),("negative","Rush fill Subject with Review Notes"),("negative","Hushed fill the feedback with nice design"),("negative","I said hush and now fill the form"),("negative","Hush"),("negative","Hello Hush fill feedback with nice design"),("negative","Push fill feedback with nice design")]
voices=cycle(["slt","awb","rms","kal","slt"])
rows=[]
def synth(i,tier,txt,voice):
 f=p/ f"clip{i:02}.wav"
 subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-f","lavfi","-i",f"flite=text='{txt}':voice={voice}","-ar","16000","-ac","1","-c:a","pcm_s16le","-y",str(f)],check=True)
 rows.append(dict(id=f.stem,tier=tier,reference=txt,voice=voice,file=str(f),noise=False))
for i,(tier,txt) in enumerate(positives+neg,1):synth(i,tier,txt,next(voices))
rng=random.Random(123)
# matched noise duplicates: exact 10dB SNR on full clip raw RMS (not microphone).
for i,base_idx in enumerate([0,1,3,11,19,24],1):
 old=rows[base_idx]; f=p/f"noise{i:02}.wav"
 with wave.open(old["file"]) as r:
  a=array.array("h",r.readframes(r.getnframes()))
  rms=math.sqrt(sum(x*x for x in a)/len(a)); sig=rms/math.sqrt(10)
  b=array.array("h",(int(max(-32768,min(32767,x+rng.gauss(0,sig)))) for x in a))
  with wave.open(str(f),"wb") as w:w.setparams(r.getparams());w.writeframes(b.tobytes())
 rows.append(dict(old,id=f.stem,tier="noise_"+old["tier"],file=str(f),noise=True,snr_db=10))
for label,gain in [("silence",0),("noise_only",1400)]:
 f=p/(label+".wav");b=array.array("h",(int(max(-32768,min(32767,rng.gauss(0,gain)))) for _ in range(3*16000)))
 with wave.open(str(f),"wb") as w:w.setnchannels(1);w.setsampwidth(2);w.setframerate(16000);w.writeframes(b.tobytes())
 rows.append(dict(id=f.stem,tier="negative",reference="",voice="none",file=str(f),noise=True))
Path("corpus.json").write_text(json.dumps(rows,indent=2))
print("CORPUS",len(rows),{k:sum(x["tier"]==k for x in rows) for k in set(x["tier"] for x in rows)})
