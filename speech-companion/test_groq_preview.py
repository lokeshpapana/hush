"""Synthetic PCM / mock HTTPS only. No provider key, internet, mic or action."""
import hashlib,io,json,struct,threading,time,unittest,urllib.request,urllib.error,wave
from groq_preview import CONSENT,HOST,MODEL,PATH,ROUTE,GroqPreviewEngine,GroqTLS,PreviewError,VerifiedFreeTier,make_preview_server,multipart
from speech_server import PACKET_MAX,MAX_PCM
ORIGIN='chrome-extension://'+'a'*32
PAIR='fixture-pair-code'
KEY='fixture-key-not-valid-real-provider-key'
FINGERPRINT=hashlib.sha256(KEY.encode()).hexdigest()
ACK={"route":ROUTE,"model":MODEL,"consent":CONSENT,"freeTierConfirmed":True,"previewOnly":True}
PCM=struct.pack('<h',1400)*(PACKET_MAX//2)
ZERO=bytes(PACKET_MAX)
class MockTransport:
 def __init__(self):self.calls=[];self.aborts=0;self.error=False;self.entered=threading.Event();self.block=False;self.released=threading.Event();self.text="Hush fill Feedback with nice, design."
 def __call__(self,key,body,ctype,cancelled):
  self.calls.append((key,body,ctype));self.entered.set()
  if self.block:self.released.wait(3)
  if self.error:raise RuntimeError('secret diagnostic must never be returned '+KEY)
  # Simulate a stale provider completion even after cancel.
  return self.text
 def abort(self):self.aborts+=1;self.released.set()
class HTTPPreviewTests(unittest.TestCase):
 def setUp(self):
  self.transport=MockTransport();self.key=KEY;self.gate=True;self.gate_calls=[];self.key_calls=0
  self.grant=VerifiedFreeTier(FINGERPRINT,free_verified=True,expires_at=time.monotonic()+120,max_requests=2,max_billed_seconds=20)
  def ref():self.key_calls+=1;return self.key
  def gate(pcm):self.gate_calls.append(pcm);return self.gate
  self.engine=GroqPreviewEngine(ref,self.grant,gate,self.transport)
  self.server,self.lock=make_preview_server(self.engine,ORIGIN,PAIR,0)
  self.t=threading.Thread(target=self.server.serve_forever,daemon=True);self.t.start()
  self.url=f'http://127.0.0.1:{self.server.server_port}';self.seq=0
 def tearDown(self):
  with self.lock:self.engine.stop()
  self.server.shutdown();self.server.server_close();self.engine.pool.shutdown(wait=True,cancel_futures=True)
 def req(self,path,body=None,h=None,method=None):
  headers={'Origin':ORIGIN,'X-Hush-Pairing':PAIR};headers.update(h or {})
  r=urllib.request.Request(self.url+'/stt/'+path,data=body,headers=headers,method=method)
  try:
   with urllib.request.urlopen(r,timeout=3) as resp:return resp.status,json.loads(resp.read() or b'{}'),resp.headers
  except urllib.error.HTTPError as e:return e.code,json.loads(e.read() or b'{}'),e.headers
 def start(self,ack=ACK):
  code,d,_=self.req('start',json.dumps(ack).encode(),{'Content-Type':'application/json'});self.assertEqual(code,200,d);self.seq=0;return d['session']
 def chunk(self,sid,p=ZERO):
  code,d,_=self.req('chunk',p,{'X-Hush-Session':sid,'X-Hush-Sequence':str(self.seq),'Content-Type':'application/octet-stream'});self.seq+=1
  if code==200:self.assertFalse(d['final']);self.assertEqual(d['text'],'');self.assertTrue(d['reviewOnly'])
  return code,d
 def phrase(self,sid):
  for p in [PCM]*3+[ZERO]*2:
   code,d=self.chunk(sid,p);self.assertEqual(code,200,d)
  results=[]
  for _ in range(30):
   time.sleep(.01);code,d=self.chunk(sid)
   if code!=200:return code,d,results
   if d['reviewFinal']:results.append(d['reviewText']);return code,d,results
   if not d['transcribing']:return code,d,results
  self.fail('mock completion timed out')
 def test_pairing_status_and_exact_session_consent(self):
  code,s,headers=self.req('status',b'');self.assertEqual(code,200)
  self.assertTrue(s['remote']);self.assertTrue(s['reviewOnly']);self.assertEqual(s['model'],MODEL);self.assertEqual(s['consent'],CONSENT);self.assertNotIn(KEY,json.dumps(s));self.assertEqual(headers['Access-Control-Allow-Origin'],ORIGIN)
  for bad in ({'Origin':'https://evil.invalid'},{'X-Hush-Pairing':'wrong'},{'Host':'attacker.invalid'}):self.assertEqual(self.req('status',b'',bad)[0],403)
  for body in [b'',b'null',json.dumps({**ACK,'freeTierConfirmed':False}).encode(),json.dumps({**ACK,'consent':'yes'}).encode(),json.dumps({**ACK,'model':'other'}).encode(),json.dumps({**ACK,'previewOnly':1}).encode()]:
   self.assertEqual(self.req('start',body,{'Content-Type':'application/json'})[0],409)
  self.assertEqual(self.key_calls,0);self.assertEqual(self.transport.calls,[])
  self.assertEqual(self.chunk('unauthorized',PCM)[0],409)
  sid=self.start();self.assertEqual(self.req('start',json.dumps(ACK).encode(),{'Content-Type':'application/json'})[0],409)
  self.assertEqual(self.key_calls,1);self.assertEqual(self.transport.calls,[])
  self.assertEqual(self.req('abort',b'',{'X-Hush-Session':'wrong'})[0],200);self.assertTrue(self.engine.active)
  self.assertEqual(self.req('abort',b'',{'X-Hush-Session':sid})[0],200);self.assertFalse(self.engine.active)
 def test_transcript_review_only_exact_and_memory_wav(self):
  sid=self.start();code,d,r=self.phrase(sid);self.assertEqual(code,200);self.assertEqual(r,['Hush fill Feedback with nice, design.']);self.assertEqual(d['requestsRemaining'],1);self.assertEqual(d['billedSecondsRemaining'],10);self.assertTrue(d['stopped']);self.assertFalse(self.engine.active)
  key,body,ctype=self.transport.calls[0];self.assertEqual(key,KEY);self.assertNotIn(KEY.encode(),body);self.assertIn(MODEL.encode(),body);self.assertNotIn(b'prompt',body)
  offset=body.index(b'RIFF');length=int.from_bytes(body[offset+4:offset+8],'little')+8
  with wave.open(io.BytesIO(body[offset:offset+length]),'rb') as w:self.assertEqual((w.getnchannels(),w.getsampwidth(),w.getframerate()),(1,2,16000));self.assertEqual(w.readframes(w.getnframes()),self.gate_calls[0])
  self.assertEqual(len(self.transport.calls),1)
 def test_gate_excludes_local_nonspeech(self):
  self.gate=False;sid=self.start();code,d,r=self.phrase(sid);self.assertEqual(code,200);self.assertEqual(r,[]);self.assertEqual(self.transport.calls,[]);self.assertEqual(len(self.gate_calls),1);self.assertEqual(d['requestsRemaining'],2)
 def test_budget_survives_sessions_stops_after_last_response(self):
  sid=self.start();self.assertEqual(len(self.phrase(sid)[2]),1);self.req('abort',b'',{'X-Hush-Session':sid})
  sid=self.start();code,d,r=self.phrase(sid);self.assertEqual(code,200);self.assertEqual(len(r),1);self.assertTrue(d['stopped']);self.assertEqual(d['requestsRemaining'],0);self.assertFalse(self.engine.active)
  self.assertEqual(self.req('start',json.dumps(ACK).encode(),{'Content-Type':'application/json'})[0],409)
  self.assertEqual(len(self.transport.calls),2);self.assertFalse(self.req('status',b'')[1]['ready'])
 def test_provider_failure_blocks_without_retry_or_diagnostics(self):
  self.transport.error=True;sid=self.start();code,d,r=self.phrase(sid);self.assertEqual(code,409);self.assertEqual(r,[]);self.assertNotIn(KEY,json.dumps(d));self.assertNotIn('secret diagnostic',json.dumps(d));self.assertFalse(self.engine.active)
  self.assertEqual(self.req('start',json.dumps(ACK).encode(),{'Content-Type':'application/json'})[0],409);self.assertEqual(len(self.transport.calls),1)
 def test_changed_key_denied(self):
  self.key='fixture-changed-key-not-real'
  self.assertEqual(self.req('start',json.dumps(ACK).encode(),{'Content-Type':'application/json'})[0],409);self.assertEqual(self.transport.calls,[])
 def test_key_change_between_approval_and_upload(self):
  sid=self.start();self.key="fixture-changed-key-after-approval";code,d,r=self.phrase(sid);self.assertEqual(code,409);self.assertEqual(r,[]);self.assertEqual(self.transport.calls,[]);self.assertFalse(self.engine.active)
 def test_stop_late_provider_completion_never_delivered(self):
  sid=self.start();self.transport.block=True;self.transport.released.clear()
  for p in [PCM]*3+[ZERO]*2:self.assertEqual(self.chunk(sid,p)[0],200)
  self.assertTrue(self.transport.entered.wait(1))
  self.assertEqual(self.req('abort',b'',{'X-Hush-Session':sid})[0],200)
  self.assertFalse(self.engine.active);self.assertEqual(self.chunk(sid)[0],409);self.assertTrue(self.transport.released.is_set())
  fresh=self.start();code,d=self.chunk(fresh);self.assertEqual(code,200);self.assertFalse(d['reviewFinal']);self.assertEqual(d['reviewText'],'');self.assertEqual(len(self.transport.calls),1)
 def test_first_review_discards_queued_second_clip_before_upload(self):
  sid=self.start();self.transport.block=True;self.transport.released.clear()
  for p in [PCM]*3+[ZERO]*2:self.assertEqual(self.chunk(sid,p)[0],200)
  self.assertTrue(self.transport.entered.wait(1))
  for p in [PCM]*3+[ZERO]*2:self.assertEqual(self.chunk(sid,p)[0],200)
  self.assertEqual(len(self.engine.waiting),0);self.transport.released.set()
  for _ in range(30):
   time.sleep(.01);code,d=self.chunk(sid)
   self.assertEqual(code,200,d)
   if d["reviewFinal"]:break
  else:self.fail("first review did not arrive")
  self.assertTrue(d["stopped"]);self.assertFalse(self.engine.active);self.assertEqual(len(self.engine.waiting),0);self.assertEqual(len(self.transport.calls),1);self.assertEqual(d["requestsRemaining"],1)
  self.assertEqual(self.chunk(sid)[0],409)
 def test_empty_or_nonspeech_first_capture_never_uploads_queued_second(self):
  for text in ("","[MUSIC]"):
   self.transport.text=text;self.transport.block=True;self.transport.entered.clear();self.transport.released.clear()
   sid=self.start();self.transport.released.clear()
   before=len(self.transport.calls)
   for p in [PCM]*3+[ZERO]*2:self.assertEqual(self.chunk(sid,p)[0],200)
   self.assertTrue(self.transport.entered.wait(1))
   for p in [PCM]*3+[ZERO]*2:self.assertEqual(self.chunk(sid,p)[0],200)
   self.transport.released.set()
   for _ in range(30):
    time.sleep(.01);code,d=self.chunk(sid)
    self.assertEqual(code,200,d)
    if d.get("stopped"):break
   else:self.fail("empty capture did not terminate")
   self.assertFalse(d["reviewFinal"]);self.assertEqual(d["reviewText"],"");self.assertFalse(self.engine.active);self.assertEqual(len(self.transport.calls),before+1);self.assertEqual(len(self.engine.waiting),0)
 def test_absolute_deadline_despite_recent_packets(self):
  stamp=[0.];self.engine.now=lambda:stamp[0]
  sid=self.start();stamp[0]=19;self.assertEqual(self.chunk(sid,ZERO)[0],200)
  stamp[0]=21;self.assertEqual(self.chunk(sid,ZERO)[0],409);self.assertFalse(self.engine.active);self.assertEqual(self.transport.calls,[])
 def test_extra_speech_cannot_erase_first_pending_review(self):
  sid=self.start();self.transport.block=True;self.transport.released.clear()
  for p in [PCM]*3+[ZERO]*2:self.assertEqual(self.chunk(sid,p)[0],200)
  self.assertTrue(self.transport.entered.wait(1))
  for p in ([PCM]*3+[ZERO]*2)*4+[PCM]*40:self.assertEqual(self.chunk(sid,p)[0],200)
  self.assertEqual(len(self.engine.waiting),0);self.transport.released.set()
  for _ in range(30):
   time.sleep(.01);code,d=self.chunk(sid);self.assertEqual(code,200)
   if d["reviewFinal"]:break
  else:self.fail("first transcript lost")
  self.assertTrue(d["stopped"]);self.assertNotIn("warning",d);self.assertEqual(len(self.transport.calls),1)
 def test_overlong_utterance_never_uploaded(self):
  sid=self.start()
  for _ in range(MAX_PCM//PACKET_MAX+3):self.assertEqual(self.chunk(sid,PCM)[0],200)
  for _ in range(5):self.assertEqual(self.chunk(sid,ZERO)[0],200)
  self.assertEqual(self.transport.calls,[]);self.assertEqual(self.gate_calls,[])
class FakeSocket:
 def __init__(self):self.shut=False
 def shutdown(self,how):self.shut=True
class FakeResponse:
 def __init__(self,status=200,body=b'{"text":"exact, value."}',ctype='application/json'):self.status=status;self.body=body;self.ctype=ctype
 def getheader(self,name):return self.ctype
 def read(self,n):return self.body[:n]
class FakeHTTPS:
 def __init__(self,*a,**kw):self.host=a;self.kw=kw;self.sock=FakeSocket();self.held_socket=self.sock;self.requests=[];self.connected=0;self.auto_open=1;self.response=FakeResponse();self.closed=0
 def connect(self):self.connected+=1
 def request(self,*a,**kw):self.requests.append((a,kw))
 def getresponse(self):self.sock=None;return self.response # emulate detach on Connection: close
 def close(self):self.closed+=1;self.sock=None
class TLSTests(unittest.TestCase):
 def test_fixed_endpoint_no_redirect_or_retry(self):
  for status,body,ctype,good in [(200,b'{"text":"exact, value."}','application/json',True),(302,b'', 'application/json',False),(429,b'{"error":"secret"}','application/json',False),(200,b'{}','application/json',False),(200,b'{"text":123}','application/json',False),(200,b'x'*20000,'application/json',False),(200,b'{"text":"bad"}','text/html',False)]:
   calls=[]
   def factory(*a,**kw):
    c=FakeHTTPS(*a,**kw);c.response=FakeResponse(status,body,ctype);calls.append(c);return c
   tls=GroqTLS(factory);data,ct=multipart(PCM*2)
   if good:self.assertEqual(tls(KEY,data,ct,lambda:False),'exact, value.')
   else:
    with self.assertRaises(PreviewError) as e:tls(KEY,data,ct,lambda:False)
    self.assertNotIn('secret',str(e.exception))
   self.assertEqual(len(calls),1);c=calls[0];self.assertEqual(c.host,(HOST,443));self.assertEqual(c.kw['context'].check_hostname,True);self.assertEqual(c.connected,1);self.assertEqual(c.auto_open,0)
   self.assertEqual(len(c.requests),1);a,kw=c.requests[0];self.assertEqual(a,('POST',PATH));self.assertEqual(kw['headers']['Authorization'],'Bearer '+KEY);self.assertEqual(kw['body'],data);self.assertTrue(c.held_socket.shut);self.assertGreater(c.closed,0)
 def test_cancel_before_request(self):
  calls=[];tls=GroqTLS(lambda *a,**kw:calls.append((a,kw)))
  self.assertEqual(tls(KEY,b'data','test',lambda:True),'');self.assertEqual(calls,[])
 def test_abort_during_response_shuts_down_detached_socket(self):
  entered=threading.Event();released=threading.Event();cancel=threading.Event();out=[];calls=[]
  class BlockingSocket(FakeSocket):
   def shutdown(self,how):super().shutdown(how);released.set()
  class BlockingResponse(FakeResponse):
   def read(self,n):entered.set();released.wait(2);return self.body[:n]
  class BlockingHTTPS(FakeHTTPS):
   def __init__(self,*a,**kw):super().__init__(*a,**kw);self.sock=self.held_socket=BlockingSocket();self.response=BlockingResponse()
  def factory(*a,**kw):c=BlockingHTTPS(*a,**kw);calls.append(c);return c
  tls=GroqTLS(factory);t=threading.Thread(target=lambda:out.append(tls(KEY,b"fixture","test",cancel.is_set)));t.start()
  self.assertTrue(entered.wait(2));cancel.set();tls.abort();t.join(2)
  self.assertFalse(t.is_alive());self.assertEqual(out,[""]);self.assertEqual(len(calls),1);self.assertTrue(calls[0].held_socket.shut);self.assertEqual(len(calls[0].requests),1)
 def test_free_attestation_expiry_and_budget(self):
  t=[0.];grant=VerifiedFreeTier(FINGERPRINT,free_verified=True,expires_at=10,max_requests=1,max_billed_seconds=10,now=lambda:t[0]);grant.check(KEY);grant.reserve(KEY,PCM*2);self.assertFalse(grant.usable());self.assertRaises(PreviewError,grant.reserve,KEY,PCM*2)
  fresh=VerifiedFreeTier(FINGERPRINT,free_verified=True,expires_at=10,now=lambda:t[0]);t[0]=10.;self.assertFalse(fresh.usable());self.assertRaises(PreviewError,fresh.check,KEY)
  self.assertRaises(PreviewError,VerifiedFreeTier,FINGERPRINT,free_verified=False,expires_at=11,now=lambda:t[0]);self.assertRaises(PreviewError,multipart,b'')
if __name__=='__main__':unittest.main()
