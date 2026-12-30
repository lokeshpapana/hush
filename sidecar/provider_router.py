"""Opt-in development routing. Never discovers accounts, credentials or billing plans."""
from dataclasses import replace
import os
import re
import time
from collections import deque
from shared_provider import (ProviderSpec, SharedProviderClient, SharedProviderError,
    TransientProviderError, choose_provider, required, validate_model)

ROUTE_PROVIDERS = ("nvidia", "groq", "cloudflare")
# Explicit ordinary hosted prototype models. No enterprise, gateway or custom endpoints.
NVIDIA_SUPER = "nvidia/nemotron-3.5-super-vl-120b-a12b"
NVIDIA_LIGHTNING = "nvidia/nemotron-3.5-lightning-30b-a3b"
NVIDIA_MODELS = {NVIDIA_SUPER, NVIDIA_LIGHTNING}
MAX_ATTEMPTS = 3

# Fail closed on evident sensitive material; this does not claim complete redaction.
SENSITIVE = re.compile(
    r"\b(?:passwords?|passcodes?|one[- ]time (?:code|password)|otp|2fa|mfa|captcha|"
    r"verification code|api[-_ ]?key|(?:access|refresh|bearer|auth) token|"
    r"secret key|private key|credit card|bank account|cvv|social security)\b"
    r"|\bnvapi-[\w-]+|\bgsk_[\w-]+|-----BEGIN [A-Z ]*PRIVATE KEY-----",
    re.IGNORECASE)

def build_routes(config, order, env=None):
    env = os.environ if env is None else env
    names = order.split(",")
    if not 1 <= len(names) <= MAX_ATTEMPTS or len(set(names)) != len(names) or any(n not in ROUTE_PROVIDERS for n in names):
        raise SharedProviderError("Select a unique explicit provider order: nvidia,groq,cloudflare (or subset).")
    routes = []
    for name in names:
        # This attestation is an operational gate, NOT an API billing-tier check.
        # It must match the exact configured model. No defaults/auto tier upgrades.
        if name == "nvidia":
            model = validate_model(required(env, "NVIDIA_MODEL"))
            if model not in NVIDIA_MODELS:
                raise SharedProviderError("NVIDIA model is outside the bounded prototype allowlist.")
            spec = ProviderSpec(name, model, "https://integrate.api.nvidia.com/v1/chat/completions",
                                required(env, "NVIDIA_API_KEY"))
        else:
            spec = choose_provider(config, name)
            if name == "cloudflare" and not spec.model.startswith("@cf/"):
                raise SharedProviderError("Only ordinary Cloudflare Workers AI catalog models are supported.")
        if env.get(f"HUSH_FREE_{name.upper()}_MODEL") != spec.model:
            raise SharedProviderError(f"Free-only account/model confirmation missing for {name}; routing refused.")
        routes.append(replace(spec, timeout=min(spec.timeout, 15), max_tokens=min(spec.max_tokens,384)))
    return routes

COMPLEX_TASK = re.compile(r"\b(?:research|reasoning|analy[sz]e|analysis|plan(?:ning)?|compare|evaluate|investigate|prove|proof|debug|strategy)\b", re.IGNORECASE | re.ASCII)
def resolve_routes(routes, instruction):
    """Deterministic stable priority; unapproved providers/models are never introduced."""
    complex_task = bool(COMPLEX_TASK.search(instruction))
    def rank(route):
        if complex_task:
            return 0 if route["provider"] == "nvidia" and route["model"] == NVIDIA_SUPER else 2 if route["provider"] == "nvidia" and route["model"] == NVIDIA_LIGHTNING else 1
        if route["provider"] == "groq" and route["model"] == "openai/gpt-oss-20b":
            return 0
        if route["provider"] == "nvidia" and route["model"] == NVIDIA_LIGHTNING:
            return 1
        if route["provider"] == "cloudflare":
            return 2
        return 3
    return sorted(routes, key=rank)

class Router:
    def __init__(self, routes, *, transport=None):
        self.routes = tuple(routes)
        if not 1 <= len(routes) <= MAX_ATTEMPTS or len({s.name for s in routes}) != len(routes):
            raise SharedProviderError("Invalid provider group.")
        self.clients = [SharedProviderClient(spec, transport=transport, strict=True) for spec in routes]
        self.recent = deque()

    def descriptor(self):
        return {**self.routes[0].descriptor(), "routes": self.route_list(), "freeOnly": True}

    def route_list(self):
        return [{"provider": s.name, "model": s.model} for s in self.routes]

    def check_scope(self, payload, instruction, context):
        grant = payload.get("consent", {})
        if (grant.get("routes") != resolve_routes(self.route_list(), instruction) or grant.get("freeOnly") is not True
                or grant.get("instruction") != instruction or grant.get("context") != context):
            raise SharedProviderError("Provider group or reviewed text changed. Approve the exact route list and task again.")
        if SENSITIVE.search(instruction + "\n" + context):
            raise SharedProviderError("Potentially sensitive task or page text. No external request was sent.")
        if any(s.api_key and s.api_key in instruction + "\n" + context for s in self.routes):
            raise SharedProviderError("Potentially sensitive task or page text. No external request was sent.")

    async def chat(self, messages, instruction=None):
        attempted = []
        order = resolve_routes(self.route_list(), instruction) if instruction is not None else self.route_list()
        indices = [next(i for i, s in enumerate(self.routes) if s.name == r["provider"]) for r in order]
        for index in indices:
            spec, client = self.routes[index], self.clients[index]
            now = time.monotonic()
            while self.recent and now - self.recent[0] >= 60:
                self.recent.popleft()
            if len(self.recent) >= 6:
                raise SharedProviderError("Provider-group request cap reached. Wait or use the offline engine.")
            self.recent.append(now)
            attempted.append({"provider": spec.name, "model": spec.model})
            try:
                result = await client.chat(messages)
            except TransientProviderError:
                continue
            except SharedProviderError:
                # No raw provider data, no cross-provider fallback after a non-transient error.
                raise SharedProviderError(f"{spec.name} stopped the reviewed route after {len(attempted)} attempt(s); no further provider was contacted.") from None
            if SENSITIVE.search(result) or any(s.api_key and s.api_key in result for s in self.routes):
                raise SharedProviderError("Potentially sensitive provider output. No result used; routing stopped.")
            return result, spec, attempted
        raise SharedProviderError("All reviewed provider attempts were temporarily unavailable. No other destination contacted.")
