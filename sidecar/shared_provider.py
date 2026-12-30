"""Optional lightweight generation using the user's existing AutoML settings.

Only allowlisted provider settings are retained from the local dotenv file. API
keys remain in this process, are sent only to their fixed provider host, are
never returned to the browser, written elsewhere, or logged. No implicit fallback.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping
from urllib.parse import quote, urlsplit
import asyncio
import math
import hmac
import os
import re
import time
from collections import deque

ALLOWED_KEYS = frozenset({
    "LLM_PROVIDER", "GROQ_API_KEY", "GROQ_MODEL",
    "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_MODEL",
    "LOCAL_LLM_BASE_URL", "OLLAMA_BASE_URL", "LOCAL_LLM_MODEL", "OLLAMA_MODEL",
    "LLM_TIMEOUT", "LLM_MAX_TOKENS", "LLM_TEMPERATURE",
})
ALLOWED_PROVIDERS = {"groq", "cloudflare", "ollama"}
DEFAULT_AUTOML_CONFIG = Path(__file__).resolve().parents[2] / "ml-assistant-automl-project" / "backend" / ".env"


class SharedProviderError(RuntimeError):
    """Safe, credential-free error suitable for a popup/status message."""


class TransientProviderError(SharedProviderError):
    """Only a bounded, already-consented group may fall back on this error."""


@dataclass(frozen=True)
class ProviderSpec:
    name: str
    model: str
    endpoint: str = field(repr=False)
    api_key: str = field(default="", repr=False)
    local: bool = False
    timeout: float = 25.0
    max_tokens: int = 384
    temperature: float = .2

    def descriptor(self) -> dict:
        return {
            "type": "hello", "version": 1, "mode": "shared", "provider": self.name,
            "model": self.model, "local": self.local, "ready": True,
            "requiresConsent": True, "requiresPairing": True,
        }


def read_provider_settings(path: Path, environment: Mapping[str, str] | None = None) -> dict[str, str]:
    """Parse dotenv bindings without interpolation; retain only known provider keys.

    As in AutoML, explicit process environment values override the same settings.
    Unknown bindings are discarded and never returned, logged, or copied.
    """
    try:
        from dotenv.parser import parse_stream
    except ImportError:
        raise SharedProviderError("Shared provider dependencies are missing. Install requirements-action-shared.txt.") from None
    if not path.is_file():
        raise SharedProviderError("AutoML provider configuration file was not found. Pass --automl-config with its existing backend .env path.")
    values: dict[str, str] = {}
    try:
        with path.open("r", encoding="utf-8-sig") as stream:
            for binding in parse_stream(stream):
                key = (binding.key or "").upper()
                if key in ALLOWED_KEYS and binding.value is not None and not binding.error:
                    values[key] = binding.value.strip()
    except (OSError, UnicodeError, ValueError):
        raise SharedProviderError("Could not read the existing AutoML provider configuration.") from None
    env = os.environ if environment is None else environment
    # Iterate names only and read values exclusively for allowlisted names.
    for name in env:
        key = name.upper()
        if key in ALLOWED_KEYS:
            values[key] = env[name].strip()
    return values


def required(config: Mapping[str, str], key: str) -> str:
    value = config.get(key, "").strip()
    if not value or "${" in value or "\n" in value or "\r" in value or "\x00" in value:
        raise SharedProviderError(f"Existing AutoML provider setting {key} is missing or invalid. Configure it in AutoML; Hush will not invent or copy credentials.")
    return value


def validate_model(model: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9_./:@-]{1,180}", model) or "://" in model:
        raise SharedProviderError("Configured provider model ID is invalid.")
    return model


def bounded_number(config: Mapping[str, str], key: str, default: float, minimum: float, maximum: float) -> float:
    if not config.get(key):
        return default
    try:
        value = float(config[key])
        if not math.isfinite(value) or value < minimum:
            raise ValueError
        return min(value, maximum)
    except (TypeError, ValueError):
        raise SharedProviderError(f"Existing AutoML setting {key} is invalid.") from None


def loopback_endpoint(raw: str) -> str:
    """Only an explicit loopback HTTP origin, no credentials/path/query or redirects."""
    try:
        parsed = urlsplit(raw)
        port = 80 if parsed.port is None else parsed.port
        if not 1 <= port <= 65535:
            raise ValueError
    except ValueError:
        raise SharedProviderError("Ollama setting must be an HTTP loopback endpoint.") from None
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "::1", "localhost"} or parsed.username or parsed.password or parsed.path not in {"", "/"} or parsed.query or parsed.fragment:
        raise SharedProviderError("Ollama setting must use 127.0.0.1, localhost, or ::1, with no credentials, path, query, or fragment.")
    host = "[::1]" if parsed.hostname == "::1" else "127.0.0.1"
    return f"http://{host}:{port}/api/chat"


def choose_provider(config: Mapping[str, str], override: str = "auto") -> ProviderSpec:
    name = (config.get("LLM_PROVIDER", "") if override == "auto" else override).strip().lower()
    if name not in ALLOWED_PROVIDERS:
        raise SharedProviderError("AutoML's selected provider is not Groq, Cloudflare or Ollama. Choose an existing provider explicitly, or use Hush's offline engine.")
    common = {
        "timeout": bounded_number(config, "LLM_TIMEOUT", 25, 1, 60),
        "max_tokens": int(bounded_number(config, "LLM_MAX_TOKENS", 384, 1, 512)),
        "temperature": bounded_number(config, "LLM_TEMPERATURE", .2, 0, 1),
    }
    if name == "groq":
        model = validate_model(required(config, "GROQ_MODEL"))
        return ProviderSpec(name, model, "https://api.groq.com/openai/v1/chat/completions", required(config, "GROQ_API_KEY"), **common)
    if name == "cloudflare":
        model = validate_model(required(config, "CLOUDFLARE_MODEL"))
        account = required(config, "CLOUDFLARE_ACCOUNT_ID")
        if not re.fullmatch(r"[a-fA-F0-9]{32}", account):
            raise SharedProviderError("AutoML Cloudflare account identifier is invalid.")
        endpoint = f"https://api.cloudflare.com/client/v4/accounts/{quote(account, safe='')}/ai/v1/chat/completions"
        return ProviderSpec(name, model, endpoint, required(config, "CLOUDFLARE_API_TOKEN"), **common)
    base = config.get("LOCAL_LLM_BASE_URL") or config.get("OLLAMA_BASE_URL") or "http://127.0.0.1:11436"
    model = validate_model(config.get("LOCAL_LLM_MODEL") or config.get("OLLAMA_MODEL") or "llama3.2:3b")
    return ProviderSpec(name, model, loopback_endpoint(base), local=True, **common)


def extension_origin(extension_id: str | None) -> str:
    if extension_id and re.fullmatch(r"[a-p]{32}", extension_id):
        return "chrome-extension://" + extension_id
    if extension_id and re.fullmatch(r"moz-extension://[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", extension_id):
        return extension_id
    raise SharedProviderError("Shared mode requires the exact Chromium extension ID or Firefox moz-extension:// internal UUID origin (--extension-id).")


def check_pairing(payload: dict, pairing_code: str) -> None:
    code = payload.get("pairingCode")
    if not isinstance(code, str) or not code.isascii() or len(code) > 128 or not hmac.compare_digest(code, pairing_code):
        raise SharedProviderError("Action Engine pairing failed. Enter the current local pairing code shown when the shared engine started.")


def check_consent(payload: dict, descriptor: dict, mode: str, context: str) -> None:
    """Require matching provider/model and explicit context choice on each request."""
    consent = payload.get("consent")
    if not isinstance(consent, dict) or consent.get("confirmed") is not True:
        raise SharedProviderError("A new approval is required for this shared-provider task.")
    if consent.get("provider") != descriptor.get("provider") or consent.get("model") != descriptor.get("model"):
        raise SharedProviderError("Provider configuration changed. Review a new approval.")
    include = consent.get("includePageContext")
    if type(include) is not bool or (not include and context):
        raise SharedProviderError("Page data was not approved for this task.")
    if mode == "chat" and (include or context):
        raise SharedProviderError("Silent chat permits message-only approval.")
    if mode in {"summary", "explain"} and not context.strip():
        raise SharedProviderError("This page analysis needs an approved source selection or the offline model.")


class SharedProviderClient:
    """One bounded request per approved generation; no retries/redirects/fallbacks."""

    def __init__(self, spec: ProviderSpec, *, transport=None, strict=False):
        self.spec = spec
        self.transport = transport
        self.strict = strict
        self.recent: deque[float] = deque()

    async def chat(self, messages: list[dict[str, str]]) -> str:
        try:
            import httpx
        except ImportError:
            raise SharedProviderError("Shared provider dependencies are missing. Install requirements-action-shared.txt.") from None
        now = time.monotonic()
        while self.recent and now - self.recent[0] >= 60:
            self.recent.popleft()
        if len(self.recent) >= 12:
            raise SharedProviderError("Hush's shared-provider request cap was reached. Wait or use the offline engine.")
        self.recent.append(now)
        spec = self.spec
        body = {"model": spec.model, "messages": messages, "stream": False}
        headers = {"Content-Type": "application/json"}
        if spec.name == "ollama":
            body["options"] = {"temperature": spec.temperature, "num_predict": spec.max_tokens}
        else:
            body.update({"temperature": spec.temperature, "max_tokens": spec.max_tokens})
            headers["Authorization"] = "Bearer " + spec.api_key
            if spec.name == "nvidia":
                headers["Accept"] = "application/json"
                if spec.model == "nvidia/nemotron-3.5-super-vl-120b-a12b":
                    # Bound reasoning within the existing short draft limit.
                    body["reasoning_effort"] = "low"
                elif spec.model == "nvidia/nemotron-3.5-lightning-30b-a3b":
                    body["reasoning_budget"] = min(64, spec.max_tokens // 4)
        try:
            # HTTPX phase timeouts alone do not bound a response that trickles bytes.
            # Native async I/O lets the deadline cancel and close the stream before releasing the server lock.
            async with asyncio.timeout(spec.timeout), httpx.AsyncClient(timeout=spec.timeout, transport=self.transport, trust_env=False, follow_redirects=False, verify=True) as http:
                # Consume a bounded response. Do not surface or log raw response bodies, authorization headers, or provider exceptions.
                async with http.stream("POST", spec.endpoint, headers=headers, json=body) as response:
                    if response.status_code != 200:
                        if response.status_code == 429:
                            raise TransientProviderError(f"{spec.name} is rate-limited or its quota is exhausted. No fallback request was sent.")
                        if response.status_code in {502, 503, 504}:
                            raise TransientProviderError(f"{spec.name} is temporarily unavailable. No fallback request was sent.")
                        raise SharedProviderError(f"{spec.name} rejected the task (HTTP {response.status_code}). No fallback request was sent.")
                    data = bytearray()
                    async for chunk in response.aiter_bytes():
                        data.extend(chunk)
                        if len(data) > 256 * 1024:
                            raise SharedProviderError("Provider response was too large. No result used.")
                import json
                decoded = json.loads(data)
        except SharedProviderError:
            raise
        except TimeoutError:
            raise TransientProviderError(f"{spec.name} exceeded the total request deadline. No fallback request was sent.") from None
        except (httpx.ConnectError, httpx.ReadError, httpx.RemoteProtocolError, httpx.TimeoutException):
            raise TransientProviderError(f"{spec.name} connection interrupted. No fallback request was sent.") from None
        except (httpx.HTTPError, ValueError, TypeError, UnicodeError):
            raise SharedProviderError(f"{spec.name} could not complete the request. Check the configured provider. No fallback request was sent.") from None
        try:
            if spec.name == "ollama":
                if decoded.get("done_reason") == "length":
                    raise SharedProviderError("Provider response exceeded the output cap. Try a shorter request.")
                message = decoded["message"]
            else:
                if self.strict and (not isinstance(decoded.get("choices"), list) or len(decoded["choices"]) != 1):
                    raise SharedProviderError("Ambiguous provider response; no result used.")
                choice = decoded["choices"][0]
                if self.strict and choice.get("finish_reason") not in {None, "stop"}:
                    raise SharedProviderError("Provider stopped without a complete safe draft; no result used.")
                if choice.get("finish_reason") == "length":
                    raise SharedProviderError("Provider response exceeded the output cap. Try a shorter request.")
                message = choice["message"]
            if message.get("tool_calls"):
                raise SharedProviderError("Provider returned an unsupported tool request. No tool was executed.")
            content = message["content"]
            if not isinstance(content, str):
                raise TypeError
            if spec.api_key and spec.api_key in content:
                raise SharedProviderError("Provider response contained credential-like content. No result used.")
            content = re.sub(r"<think>.*?</think>", "", content, flags=re.DOTALL | re.IGNORECASE).strip()
            if not content or len(content) > 2000:
                raise SharedProviderError("Provider returned no usable bounded text. Try a shorter request.")
            return content
        except SharedProviderError:
            raise
        except (IndexError, KeyError, TypeError, AttributeError):
            raise SharedProviderError("Provider returned an unsupported response. No action was executed.") from None
