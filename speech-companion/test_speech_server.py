import json,threading,time,unittest,urllib.request,urllib.error,struct
from speech_server import Engine,make_server,PACKET_MAX,LowConfidence
O="chrome-extension://"+'a'*32;P="fixture-pair-code"
class Suite(unittest.TestCase):
 def setUp(self):
  self.calls=[];self.engine=Engine(lambda pcm,cancelled:(self.calls.append(len(pcm)) or "Hush, fill Feedback with test"))
  self.server,self.lock=make_server(self.engine,lambda:None,O,P,0)
  self.t=threading.Thread(target=self.server.serve_forever,daemon=True);self.t.start()
  self.url=f"http://127.0.0.1:{self.server.server_port}"
 def tearDown(self):
  self.engine.stop();self.server.shutdown();self.server.server_close();self.engine.pool.shutdown()
 def req(self,path,body=None,h=None,method=None):
  headers={"Origin":O,"X-Hush-Pairing":P};headers.update(h or {})
  request=urllib.request.Request(self.url+path,data=body,headers=headers,method=method)
  try:
   with urllib.request.urlopen(request,timeout=3) as r:return r.status, json.loads(r.read() or b"{}"),r.headers
  except urllib.error.HTTPError as e:return e.code,json.loads(e.read() or b"{}"),e.headers
 def test_origin_pair_denial(self):
  for h in ({"Origin":"https://example.com"},{"X-Hush-Pairing":"wrong"},{"Origin":"chrome-extension://"+'b'*32},{"Origin":""}):
   code,_,headers=self.req("/stt/status",h=h)
   self.assertEqual(code,403)
   if h.get("Origin")!=O and "Origin" in h:self.assertIsNone(headers.get("Access-Control-Allow-Origin"))
  self.assertEqual(self.calls,[])
 def test_status_preflight(self):
  code,data,headers=self.req('/stt/status')
  self.assertEqual(code,200);self.assertFalse(data["remote"]);self.assertNotIn('token',data)
  self.assertEqual(headers['Access-Control-Allow-Origin'],O)
  post_code,post_data,_=self.req('/stt/status',b'')
  self.assertEqual(post_code,200);self.assertEqual(post_data,data)
  self.assertEqual(self.req('/stt/status',b'',{'Origin':''})[0],403)
  self.assertEqual(self.req('/stt/chunk',h={'Access-Control-Request-Method':'POST'},method="OPTIONS")[0],204)
 def test_repeated_and_abort(self):
  sid=self.req('/stt/start',b'')[1]['session']
  self.assertEqual(self.req('/stt/start',b'')[0],409)
  seq=0;results=[]
  def chunk(p):
   nonlocal seq
   code,d,_=self.req('/stt/chunk',p,{'X-Hush-Session':sid,'X-Hush-Sequence':str(seq),'Content-Type':'application/octet-stream'})
   seq+=1;self.assertEqual(code,200,d)
   if d["final"]:results.append(d["text"])
  voiced=struct.pack("<h",1400)*(PACKET_MAX//2)
  for repeat in range(2):
   for _ in range(3):chunk(voiced)
   for _ in range(5):chunk(bytes(PACKET_MAX));time.sleep(.02)
  self.assertEqual(len(results),2);self.assertEqual(len(self.calls),2)
  self.assertEqual(self.req('/stt/abort',b'',{'X-Hush-Session':sid})[0],200)
  self.assertEqual(self.req('/stt/chunk',bytes(PACKET_MAX),{'X-Hush-Session':sid,'X-Hush-Sequence':str(seq),'Content-Type':'application/octet-stream'})[0],409)
 def test_noise_annotation_not_a_transcript(self):
  self.engine.transcribe=lambda pcm,cancelled:"[BLANK_AUDIO]"
  sid=self.req("/stt/start",b"")[1]["session"];seq=0
  voiced=struct.pack("<h",1400)*(PACKET_MAX//2)
  for p in [voiced]*3+[bytes(PACKET_MAX)]*8:
   code,d,_=self.req("/stt/chunk",p,{"X-Hush-Session":sid,"X-Hush-Sequence":str(seq),"Content-Type":"application/octet-stream"});seq+=1
   self.assertEqual(code,200,d);self.assertFalse(d["final"]);time.sleep(.02)
  self.assertTrue(self.engine.active)
 def test_oversized_transcript_not_truncated(self):
  self.engine.transcribe=lambda pcm,cancelled:"Hush, fill Feedback with "+"x"*2018
  sid=self.req("/stt/start",b"")[1]["session"];seq=0;warnings=[]
  voiced=struct.pack("<h",1400)*(PACKET_MAX//2)
  for p in [voiced]*3+[bytes(PACKET_MAX)]*8:
   code,d,_=self.req("/stt/chunk",p,{"X-Hush-Session":sid,"X-Hush-Sequence":str(seq),"Content-Type":"application/octet-stream"});seq+=1
   self.assertEqual(code,200,d);self.assertFalse(d["final"]);self.assertEqual(d["text"],"");time.sleep(.02)
   if d.get("warning"):warnings.append(d["warning"])
  self.assertEqual(len(warnings),1);self.assertTrue(self.engine.active)
 def test_low_confidence_is_nonfatal(self):
  def bad(pcm,cancelled):raise LowConfidence("uncertain")
  self.engine.transcribe=bad
  sid=self.req("/stt/start",b"")[1]["session"];seq=0;warnings=[]
  voiced=struct.pack("<h",1400)*(PACKET_MAX//2)
  for n in range(3):
   for p in [voiced]*3+[bytes(PACKET_MAX)]*6:
    code,d,_=self.req("/stt/chunk",p,{"X-Hush-Session":sid,"X-Hush-Sequence":str(seq),"Content-Type":"application/octet-stream"});seq+=1
    self.assertEqual(code,200,d);self.assertFalse(d["final"]);time.sleep(.02)
    if d.get("warning"):warnings.append(d["warning"])
  self.assertEqual(len(warnings),3);self.assertTrue(self.engine.active)
 def test_decoder_recovery(self):
  attempts=[]
  def transcribe(pcm,cancelled):
   attempts.append(1)
   if len(attempts)==1:raise RuntimeError("decoder failure")
   return "Hush, fill Feedback with test"
  self.engine.transcribe=transcribe
  sid=self.req("/stt/start",b"")[1]["session"];seq=0;results=[];warnings=[]
  def chunk(p):
   nonlocal seq
   code,d,_=self.req("/stt/chunk",p,{"X-Hush-Session":sid,"X-Hush-Sequence":str(seq),"Content-Type":"application/octet-stream"});seq+=1
   self.assertEqual(code,200,d)
   if d.get("warning"):warnings.append(d["warning"])
   if d.get("final"):results.append(d["text"])
  voiced=struct.pack("<h",1400)*(PACKET_MAX//2)
  for _ in range(2):
   for i in range(3):chunk(voiced)
   for i in range(5):chunk(bytes(PACKET_MAX));time.sleep(.02)
  self.assertEqual(len(warnings),1);self.assertEqual(len(results),1);self.assertTrue(self.engine.active)
 def test_overlong_audio_never_becomes_a_partial_command(self):
  from speech_server import MAX_PCM
  sid=self.req('/stt/start',b'')[1]['session'];seq=0;warnings=[];results=[]
  voiced=struct.pack("<h",1400)*(PACKET_MAX//2)
  def chunk(p):
   nonlocal seq
   code,d,_=self.req('/stt/chunk',p,{'X-Hush-Session':sid,'X-Hush-Sequence':str(seq),'Content-Type':'application/octet-stream'});seq+=1
   self.assertEqual(code,200,d)
   if d.get('warning'):warnings.append(d['warning'])
   if d['final']:results.append(d['text'])
  # Even if the continuation could sound like a new wake command, it is
  # discarded until the excessive utterance actually ends.
  for _ in range(MAX_PCM//PACKET_MAX+5):chunk(voiced)
  self.assertTrue(self.engine.discarding)
  for _ in range(2):chunk(voiced)
  for _ in range(5):chunk(bytes(PACKET_MAX));time.sleep(.02)
  self.assertEqual(self.calls,[]);self.assertEqual(results,[])
  self.assertEqual(len(warnings),1);self.assertIn('exceeded',warnings[0])
  self.assertFalse(self.engine.discarding)
  # Normal short subsequent speech still works without permission reset.
  for _ in range(3):chunk(voiced)
  for _ in range(5):chunk(bytes(PACKET_MAX));time.sleep(.02)
  self.assertEqual(len(results),1);self.assertEqual(len(self.calls),1)
 def test_stop_clears_overlong_discard_state(self):
  from speech_server import MAX_PCM
  sid=self.engine.start();voiced=struct.pack("<h",1400)*(PACKET_MAX//2)
  for n in range(MAX_PCM//PACKET_MAX+1):self.engine.chunk(sid,n,voiced)
  self.assertTrue(self.engine.discarding);self.engine.stop()
  self.assertFalse(self.engine.discarding);self.assertEqual(self.calls,[])
 def test_nonempty_transcript_needs_valid_confidence(self):
  from types import SimpleNamespace
  from speech_server import check_segment_confidence
  for probability in (float("nan"),float("inf"),None,1.01,-.1,.44):
   with self.subTest(probability=probability):
    with self.assertRaises(LowConfidence):
     check_segment_confidence([SimpleNamespace(text="Hush fill Feedback with test",probability=probability)])
  check_segment_confidence([SimpleNamespace(text="",probability=float("nan"))])
  check_segment_confidence([SimpleNamespace(text="Hush fill Feedback with test",probability=.45)])
 def test_wrong_session(self):
  sid=self.req('/stt/start',b'')[1]['session']
  self.assertEqual(self.req('/stt/abort',b'',{'X-Hush-Session':'wrong'})[0],200)
  self.assertTrue(self.engine.active)
  self.assertEqual(self.req('/stt/chunk',b'x',{'X-Hush-Session':sid,'X-Hush-Sequence':'0','Content-Type':'application/octet-stream'})[0],409)
  self.assertFalse(self.engine.active)
if __name__=='__main__':unittest.main()
