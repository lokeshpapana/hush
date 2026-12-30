"""Bounded, no-key public search. Retrieved material is data, never instructions.

No general web, page context, model inference, proxy, arbitrary URL or redirects.
Wikipedia intros, Crossref publication metadata and arXiv preprint author's abstract excerpts cannot establish all claims.
"""
from __future__ import annotations
import asyncio
import datetime
import ipaddress
import io
import json
import re
import socket
import ssl
import time
import threading
import xml.etree.ElementTree as ET
import unicodedata
from collections import deque
from urllib.parse import urlencode, quote

SOURCES = ("wikipedia", "crossref", "arxiv")
CAPABILITY = {"sources": list(SOURCES), "maxQuery": 300, "maxResults": 9,
              "maxRequests": 4, "publicOnly": True, "modelFree": True}
MAX_BODY = 512 * 1024
REQUEST_TIMEOUT = 5
TOTAL_TIMEOUT = 12
MAX_REQUESTS = 4
MAX_PER_MINUTE = 6
HOST_PATH = {"en.wikipedia.org": "/w/api.php", "api.crossref.org": "/works", "export.arxiv.org": "/api/query"}
ARXIV_HOST = "export.arxiv.org"
ARXIV_COOLDOWN = 3
_ARXIV_LOCK = threading.Lock()
_arxiv_in_flight = False
_arxiv_next_at = 0.0
# The arXiv API terms apply across installations. Use one companion only.
# https://info.arxiv.org/help/api/tou.html ; https://info.arxiv.org/help/api/user-manual.html

class ResearchError(ValueError):
    pass

class ArxivCooldown(ResearchError):
    pass

def _claim_arxiv():
    global _arxiv_in_flight
    with _ARXIV_LOCK:
        if _arxiv_in_flight or time.monotonic() < _arxiv_next_at:
            raise ArxivCooldown("arXiv cooldown: wait at least three seconds after the last request.")
        _arxiv_in_flight=True

def _finish_arxiv():
    global _arxiv_in_flight, _arxiv_next_at
    with _ARXIV_LOCK:
        _arxiv_in_flight=False
        _arxiv_next_at=time.monotonic()+ARXIV_COOLDOWN

def validate_request(payload: dict) -> tuple[str, tuple[str, ...]]:
    if not isinstance(payload, dict) or set(payload) != {"type","version","query","sources","pairingCode","consent"} or payload.get("type") != "research" or type(payload.get("version")) is not int or payload["version"] != 1:
        raise ResearchError("Unsupported public research request.")
    query, sources, consent = payload["query"], payload["sources"], payload["consent"]
    if not isinstance(query, str) or not query or query != query.strip() or len(query) > 300 or any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in query):
        raise ResearchError("Enter a short explicit public query (up to 300 characters).")
    # Fail closed on obvious secret/contact patterns and arbitrary URLs. Query may
    # still contain private words, so the UI must show and approve exact text.
    if re.search(r"(?:https?://|\bwww\.|\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b|\b(?:gsk_|nvapi-|sk-|hf_|Bearer\s+|api\s*key\s*[:=]|password\s*[:=])|(?:\d[ -]?){13,})", query, re.I):
        raise ResearchError("Use public keywords only (no URLs, contacts or credentials).")
    if not isinstance(sources, list) or not sources or len(sources)>len(SOURCES) or any(type(s) is not str or s not in SOURCES for s in sources) or len(set(sources)) != len(sources):
        raise ResearchError("Choose the supported public research sources.")
    if not isinstance(consent, dict) or set(consent) != {"confirmed","query","sources","publicOnly"} or consent.get("confirmed") is not True or consent.get("publicOnly") is not True or consent.get("query") != query or consent.get("sources") != sources:
        raise ResearchError("Approve the exact public query and source destinations first.")
    return query, tuple(sources)

async def _resolve_public(host: str) -> list[str]:
    info = await asyncio.get_running_loop().getaddrinfo(host, 443, type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP)
    addresses = sorted({i[4][0] for i in info})
    # Reject the entire resolution if any non-public answer occurs; connection
    # uses the validated numeric address, not another DNS lookup.
    if not addresses:
        raise ResearchError("Public source did not resolve.")
    for addr in addresses:
        ip = ipaddress.ip_address(addr)
        if not ip.is_global or ip.is_multicast or ip.is_unspecified or ip.is_reserved or ip.is_loopback or ip.is_link_local or (getattr(ip, "ipv4_mapped", None) is not None):
            raise ResearchError("Public source DNS returned a disallowed address.")
    return addresses

async def _read_body(reader, headers) -> bytes:
    body = bytearray()
    if "transfer-encoding" in headers:
        if headers["transfer-encoding"].lower() != "chunked" or "content-length" in headers:
            raise ResearchError("Unsupported HTTP transfer framing.")
        while True:
            line = await reader.readuntil(b"\r\n")
            if len(line)>128 or not re.fullmatch(rb"[0-9a-fA-F]+\r\n", line):
                raise ResearchError("Invalid HTTP chunk framing.")
            size = int(line[:-2],16)
            if size == 0:
                # No trailers are needed or interpreted; connection closes.
                break
            if size > MAX_BODY - len(body):
                raise ResearchError("Public response is too large.")
            body += await reader.readexactly(size)
            if await reader.readexactly(2) != b"\r\n":
                raise ResearchError("Invalid HTTP chunk framing.")
    elif "content-length" in headers:
        length=headers["content-length"]
        if not re.fullmatch(r"[0-9]{1,9}", length) or int(length)>MAX_BODY:
            raise ResearchError("Public response is too large or invalid.")
        body += await reader.readexactly(int(length))
    else:
        while True:
            block=await reader.read(min(16384, MAX_BODY+1-len(body)))
            if not block: break
            body += block
            if len(body)>MAX_BODY:
                raise ResearchError("Public response is too large.")
    return bytes(body)

async def fetch_source(host: str, path: str, params: dict) -> dict:
    if HOST_PATH.get(host) != path:
        raise ResearchError("Unsupported public source endpoint.")
    target=path+"?"+urlencode(params)
    if len(target)>4608:
        raise ResearchError("Public query exceeds request budget.")
    media_type="application/atom+xml" if host==ARXIV_HOST else "application/json"
    writer=None
    async with asyncio.timeout(REQUEST_TIMEOUT):
        try:
            addresses=await _resolve_public(host)
            # IPv4 first; retry other validated public addresses on ordinary
            # connection failure, never on a TLS/certificate failure.
            for addr in sorted(addresses,key=lambda a: ":" in a):
                try:
                    reader,writer=await asyncio.open_connection(addr,443,ssl=ssl.create_default_context(),server_hostname=host,limit=32768)
                    break
                except ssl.SSLError:
                    raise
                except OSError:
                    continue
            if writer is None:
                raise ResearchError("Public source connection failed.")
            request=(f"GET {target} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: HushPublicResearch/1.0 (manual educational public queries)\r\n"
                     f"Accept: {media_type}\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n").encode("ascii")
            writer.write(request); await writer.drain()
            header=await reader.readuntil(b"\r\n\r\n")
            lines=header.decode("iso-8859-1").split("\r\n")
            if not re.fullmatch(r"HTTP/1\.[01] 200(?: .*)?",lines[0]):
                raise ResearchError("Public source returned a non-success response (redirects are not followed).")
            headers={}
            for line in lines[1:]:
                if not line:continue
                key,sep,val=line.partition(":")
                key=key.lower()
                if not sep or not re.fullmatch(r"[a-z0-9-]+",key) or (key in headers and key in {"content-type","content-length","content-encoding","transfer-encoding"}):
                    raise ResearchError("Invalid or duplicated HTTP framing headers.")
                # Do not retain cookies or any unused response headers.
                if key in {"content-type","content-length","content-encoding","transfer-encoding"}:headers[key]=val.strip()
            if headers.get("content-type","").split(";",1)[0].strip().lower()!=media_type or headers.get("content-encoding","identity").lower()!="identity":
                raise ResearchError("Unsupported source response type or encoding.")
            raw=await _read_body(reader,headers)
            if host==ARXIV_HOST: return _parse_atom(raw)
            try:
                result=json.loads(raw)
            except (ValueError,UnicodeError,RecursionError):
                raise ResearchError("Invalid public source JSON.") from None
            if not isinstance(result,dict):
                raise ResearchError("Invalid public source response.")
            return result
        finally:
            if writer:
                # Closing the transport does not wait for a remote SSL close_notify.
                writer.close()
                if host==ARXIV_HOST:
                    # One connection at a time: abort any pending TLS close handshake.
                    writer.transport.abort()

async def fetch_json(host: str, path: str, params: dict) -> dict:
    """Retain strict JSON helper for callers/testing old endpoints."""
    if host == ARXIV_HOST:
        raise ResearchError("Use the public Atom source dispatcher.")
    return await fetch_source(host,path,params)

ATOM = "{http://www.w3.org/2005/Atom}"
ARXIV_ID = re.compile(r"(?:[0-9]{4}\.[0-9]{4,5}|[a-z][a-z0-9-]*(?:\.[a-z]{2})?/[0-9]{7})(?:v[1-9][0-9]{0,2})?",re.I)

def _parse_atom(raw: bytes) -> dict:
    """Single bounded UTF-8 Atom document; no DTD/entity or external content."""
    if not isinstance(raw,bytes) or not raw or len(raw)>MAX_BODY:
        raise ResearchError("Invalid public Atom response size.")
    try:
        text=raw.decode("utf-8-sig")
    except UnicodeError:
        raise ResearchError("Invalid public Atom encoding.") from None
    if re.search(r"<!\s*(?:DOCTYPE|ENTITY)\b",text,re.I) or "\0" in text:
        raise ResearchError("DTD/entities are forbidden in public Atom responses.")
    decl=re.match(r"\s*<\?xml\b[^?]*encoding\s*=\s*['\"]([^'\"]+)['\"]",text,re.I)
    if decl and decl.group(1).lower() not in {"utf-8","utf8"}:
        raise ResearchError("Only UTF-8 public Atom responses are supported.")
    try:
        depth=nodes=0
        parser=ET.iterparse(io.StringIO(text),events=("start","end"))
        for event,_ in parser:
            if event=="start":
                depth+=1;nodes+=1
                if depth>32 or nodes>5000:
                    raise ResearchError("Public Atom structure exceeds bounds.")
            else:
                depth-=1
        root=parser.root
    except (ET.ParseError,RecursionError,ValueError) as exc:
        if isinstance(exc,ResearchError):raise
        raise ResearchError("Invalid public Atom response.") from None
    if root.tag != ATOM+"feed":
        raise ResearchError("Invalid public Atom feed.")
    entries=[]
    # Do not trust link, PDF, DOI, author or other URL attributes from a result.
    # Only plain id/title/summary children are considered, never nested XML.
    for entry in root.findall(ATOM+"entry")[:3]:
        item={}
        for tag in ("id","title","summary"):
            children=entry.findall(ATOM+tag)
            if len(children)==1 and not len(children[0]):
                item[tag]=children[0].text
        if set(item)=={"id","title","summary"}:entries.append(item)
    return {"entries":entries}

def _clean(value, max_chars: int) -> str:
    if not isinstance(value,str): return ""
    return " ".join("".join(c if unicodedata.category(c) not in {"Cc","Cf","Cs"} else " " for c in value).split())[:max_chars]

def _extract(value: str) -> str:
    # A maximum of 25 words from a single public article, as data only.
    words=[]
    for word in _clean(value,6000).split()[:25]:
        if len(" ".join([*words,word]))>1000:break
        words.append(word)
    return " ".join(words)

def _now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")

async def _wikipedia(query, get):
    search=await get("en.wikipedia.org","/w/api.php",{"action":"query","list":"search","srsearch":query,"srnamespace":0,"srlimit":3,"format":"json","formatversion":2,"utf8":1})
    items=search.get("query",{}).get("search",[])
    ids=[]
    if not isinstance(items,list): raise ResearchError("Invalid Wikipedia search result.")
    for item in items[:3]:
        pid=item.get("pageid") if isinstance(item,dict) else None
        if type(pid) is int and 0<pid<10**12 and pid not in ids:ids.append(pid)
    if not ids:return []
    details=await get("en.wikipedia.org","/w/api.php",{"action":"query","prop":"extracts","exintro":1,"explaintext":1,"exlimit":3,"pageids":"|".join(map(str,ids)),"format":"json","formatversion":2,"utf8":1})
    pages=details.get("query",{}).get("pages",[])
    if not isinstance(pages,list): raise ResearchError("Invalid Wikipedia source data.")
    out=[]
    seen=set()
    for page in pages[:3]:
        if not isinstance(page,dict):continue
        pid=page.get("pageid")
        if type(pid) is not int or pid not in ids or pid in seen or page.get("ns") != 0 or page.get("missing") is True:continue
        title=_clean(page.get("title"),160);evidence=_extract(page.get("extract"))
        if title and evidence:
            seen.add(pid)
            out.append({"source":"wikipedia","title":title,"url":f"https://en.wikipedia.org/?curid={pid}","evidence":evidence,"kind":"article_extract","retrievedAt":_now()})
    return out

DOI = re.compile(r"10\.\d{4,9}/[-._;()/+:a-zA-Z0-9]{1,180}")
async def _crossref(query,get):
    resp=await get("api.crossref.org","/works",{"query.bibliographic":query,"rows":3,"select":"DOI,title,published,container-title,type"})
    items=resp.get("message",{}).get("items",[])
    if not isinstance(items,list):raise ResearchError("Invalid Crossref source data.")
    out=[];seen=set()
    def first(seq):return seq[0] if isinstance(seq,list) and seq else ""
    for item in items[:3]:
        if not isinstance(item,dict):continue
        doi=item.get("DOI")
        if not isinstance(doi,str) or not DOI.fullmatch(doi) or doi.lower() in seen or any(segment in {".",".."} for segment in doi.split("/")):continue
        title=_clean(first(item.get("title")),200)
        if not title:continue
        seen.add(doi.lower())
        venue=_clean(first(item.get("container-title")),100)
        dates=item.get("published",{})
        parts=first(dates.get("date-parts")) if isinstance(dates,dict) else []
        year=str(parts[0]) if isinstance(parts,list) and parts and type(parts[0]) is int and 1000<=parts[0]<=9999 else "unknown"
        # Bibliographic metadata only—not a claim about paper content/results.
        evidence=f"Publication title: {title}. Year: {year}."
        if venue: evidence+=f" Venue: {venue}."
        out.append({"source":"crossref","title":title,"url":"https://doi.org/"+quote(doi,safe="/.-_()"),"evidence":evidence,"kind":"publication_metadata","retrievedAt":_now()})
    return out

async def _arxiv(query,get):
    # Escape quote and backslash within one permitted all-fields phrase.
    escaped=query.replace("\\","\\\\").replace('"','\\"')
    result=await get(ARXIV_HOST,"/api/query",{"search_query":'all:"'+escaped+'"',"start":0,"max_results":3,"sortBy":"relevance"})
    items=result.get("entries",[])
    if not isinstance(items,list):raise ResearchError("Invalid arXiv feed data.")
    out=[];seen=set()
    for item in items[:3]:
        if not isinstance(item,dict) or not isinstance(item.get("id"),str):continue
        raw_id=item["id"]
        # The official Atom id can legitimately use HTTP; never follow it.
        # Construct our own canonical HTTPS abstract link only.
        prefix=next((p for p in ("http://arxiv.org/abs/","https://arxiv.org/abs/") if raw_id.startswith(p)),None)
        if prefix is None:continue
        identifier=raw_id[len(prefix):]
        if not ARXIV_ID.fullmatch(identifier) or identifier.lower() in seen:continue
        title=_clean(item.get("title"),200);evidence=_extract(item.get("summary"))
        if not title or not evidence:continue
        seen.add(identifier.lower())
        out.append({"source":"arxiv","title":title,"url":"https://arxiv.org/abs/"+identifier,
                    "evidence":evidence,"kind":"preprint_abstract","retrievedAt":_now()})
    return out

def render_receipt(records: list[dict]) -> str:
    """No synthesis: each rendered cited line must be copied from its receipt."""
    if len(records)>CAPABILITY["maxResults"]:raise ResearchError("Citation count exceeds the result budget.")
    lines=[]
    for i,record in enumerate(records,1):
        if record.get("id")!=f"S{i}" or not isinstance(record.get("evidence"),str) or not record["evidence"] or len(record["evidence"])>1000:
            raise ResearchError("Invalid source receipt.")
        url=record["url"]
        if not isinstance(url,str) or len(url)>600:
            raise ResearchError("Invalid citation destination.")
        if record["source"]=="wikipedia":
            valid=record["kind"]=="article_extract" and re.fullmatch(r"https://en\.wikipedia\.org/\?curid=\d{1,12}",url)
        elif record["source"]=="crossref":
            from urllib.parse import unquote
            valid=record["kind"]=="publication_metadata" and url.startswith("https://doi.org/") and DOI.fullmatch(unquote(url[len("https://doi.org/"):]))
        elif record["source"]=="arxiv":
            prefix="https://arxiv.org/abs/"
            valid=record["kind"]=="preprint_abstract" and url.startswith(prefix) and ARXIV_ID.fullmatch(url[len(prefix):]) and len(record["evidence"].split())<=25
        else:valid=False
        if not valid:raise ResearchError("Invalid citation destination.")
        lines.append(f"[{record['id']}] {record['evidence']}\n{url}")
    text="\n\n".join(lines) if lines else "No source evidence found. Cannot support a claim."
    if len(text)>12000:raise ResearchError("Citation output exceeds the result budget.")
    return text

class ResearchService:
    def __init__(self, fetch=fetch_source):
        self._fetch=fetch
        self._times=deque()
        self._busy=False
    async def run(self, payload):
        query,sources=validate_request(payload)
        now=time.monotonic()
        while self._times and now-self._times[0]>=60:self._times.popleft()
        if self._busy:raise ResearchError("Another public research request is in progress.")
        if len(self._times)>=MAX_PER_MINUTE:raise ResearchError("Public research limit reached; wait one minute.")
        self._times.append(now);self._busy=True
        requests=0;records=[];errors=[]
        async def get(host,path,params):
            nonlocal requests
            if requests>=MAX_REQUESTS:raise ResearchError("Public research request budget exhausted.")
            if host==ARXIV_HOST:
                _claim_arxiv()  # cooldown skip does not consume network budget
                try:
                    requests+=1
                    return await self._fetch(host,path,params)
                finally:
                    _finish_arxiv()
            requests+=1
            return await self._fetch(host,path,params)
        try:
            try:
                async with asyncio.timeout(TOTAL_TIMEOUT):
                    for source in sources:
                        try:
                            records.extend(await {"wikipedia":_wikipedia,"crossref":_crossref,"arxiv":_arxiv}[source](query,get))
                        except ArxivCooldown as exc:
                            errors.append(str(exc))
                        except (ResearchError, OSError, ValueError, TypeError, AttributeError, asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
                            errors.append(f"{source}: unavailable or invalid response.")
            except asyncio.TimeoutError:
                errors.append("Public research total time limit reached.")
            records=[{"id":f"S{i}",**r} for i,r in enumerate(records,1)]
            limitations=["Public source search only: Wikipedia article excerpts (secondary summaries), Crossref bibliographic metadata, and arXiv preprint abstracts, not whole-web search or full paper review.",
                         "These retrieved snippets and metadata are evidence, not verified conclusions; unsupported claims are refused. Sources may be incomplete or wrong.",
                         "arXiv abstracts contain author-reported preprint claims, not independently verified or necessarily peer-reviewed results. No paper content/PDF is retrieved."]
            limitations.extend(errors)
            def receipt():
                return {"ok":True,"status":"partial" if records and errors else ("complete" if records else "no_evidence"),
                        "query":query,"sources":records,"text":render_receipt(records),"limitations":limitations,"requests":requests}
            # Client counts UTF-8 wire bytes, not code points. Drop whole trailing
            # source records only (keep citation IDs/text synchronized).
            while len(json.dumps(receipt(),ensure_ascii=False).encode("utf-8"))>64*1024 and records:
                records.pop()
                if "Receipt reduced to its bounded wire size." not in errors:
                    errors.append("Receipt reduced to its bounded wire size.");limitations.append(errors[-1])
            return receipt()
        finally:
            self._busy=False
