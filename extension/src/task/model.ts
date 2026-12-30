import type { ActionKind } from "./types";

declare const __HUSH_DEV_PROVIDER_GROUP__: boolean;
const groupEnabled = typeof __HUSH_DEV_PROVIDER_GROUP__ === "undefined" || __HUSH_DEV_PROVIDER_GROUP__;
export type ProviderRoute = { provider: "nvidia" | "groq" | "cloudflare"; model: string };
export function resolveProviderRoutes(routes: ProviderRoute[], instruction: string): ProviderRoute[] {
  const complex = /\b(?:research|reasoning|analy[sz]e|analysis|plan(?:ning)?|compare|evaluate|investigate|prove|proof|debug|strategy)\b/i.test(instruction);
  const rank = (r: ProviderRoute) => complex ? (r.provider === "nvidia" && r.model === "nvidia/nemotron-3.5-super-vl-120b-a12b" ? 0 : r.provider === "nvidia" && r.model === "nvidia/nemotron-3.5-lightning-30b-a3b" ? 2 : 1)
    : r.provider === "groq" && r.model === "openai/gpt-oss-20b" ? 0 : r.provider === "nvidia" && r.model === "nvidia/nemotron-3.5-lightning-30b-a3b" ? 1 : r.provider === "cloudflare" ? 2 : 3;
  return [...routes].sort((a,b)=>rank(a)-rank(b));
}
export type EngineDescriptor = {
  mode: "local" | "shared";
  provider: "smollm2" | "nvidia" | "groq" | "cloudflare" | "ollama";
  model: string;
  local: boolean;
  requiresConsent: boolean;
  requiresPairing: boolean;
  routes?: ProviderRoute[];
  freeOnly?: true;
};
export type ResultMethod = "local_model" | "local_model_extractive" | "extractive_fallback" | "shared_provider" | "provider_extractive";
export type ModelResult = { text: string; model: string; method: ResultMethod; timingMs: number; engine: EngineDescriptor; attemptedProviders?: ProviderRoute[] };
export const providerLabel = (provider: EngineDescriptor["provider"]) => ({ nvidia: "NVIDIA NIM", smollm2: "Offline SmolLM2", groq: "Groq", cloudflare: "Cloudflare Workers AI", ollama: "Local Ollama" })[provider];

function parseDescriptor(reply: any): EngineDescriptor {
  if (!reply || reply.type !== "hello" || reply.version !== 1 || reply.ready !== true ||
      typeof reply.model !== "string" || !/^[A-Za-z0-9_./:@-]{1,180}$/.test(reply.model) ||
      !["smollm2", "nvidia", "groq", "cloudflare", "ollama"].includes(reply.provider)) {
    throw new Error("Unexpected Action Engine. No task or page data was sent; restart run_actions.bat.");
  }
  let routes: ProviderRoute[] | undefined;
  if (reply.routes !== undefined) {
    if (!groupEnabled || reply.freeOnly !== true || !Array.isArray(reply.routes) || reply.routes.length < 1 || reply.routes.length > 3 ||
        reply.routes.some((r: any) => !r || Object.keys(r).length !== 2 || !["nvidia","groq","cloudflare"].includes(r.provider) || typeof r.model !== "string" || !/^[A-Za-z0-9_./:@-]{1,180}$/.test(r.model)) ||
        new Set(reply.routes.map((r:any)=>r.provider)).size !== reply.routes.length ||
        reply.routes[0].provider !== reply.provider || reply.routes[0].model !== reply.model) {
      throw new Error("Unrecognized or unavailable development provider group. No task data sent.");
    }
    routes = reply.routes;
  }
  const localMode = reply.mode === "local" && reply.provider === "smollm2" && reply.local === true && reply.requiresConsent === false && reply.requiresPairing === false;
  const sharedMode = reply.mode === "shared" && ["groq", "cloudflare", "ollama"].includes(reply.provider) &&
    reply.local === (reply.provider === "ollama") && reply.requiresConsent === true && reply.requiresPairing === true;
  const groupMode = !!routes && reply.mode === "shared" && reply.local === false && reply.requiresConsent === true && reply.requiresPairing === true;
  if (routes ? !groupMode : !localMode && !sharedMode) throw new Error("Unknown engine destination. No task or page data was sent.");
  return { mode: reply.mode, provider: reply.provider, model: reply.model, local: reply.local, requiresConsent: reply.requiresConsent, requiresPairing: reply.requiresPairing, ...(routes ? { routes, freeOnly: true as const } : {}) };
}

async function connectEngine(): Promise<{ socket: WebSocket; descriptor: EngineDescriptor }> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket("ws://127.0.0.1:9138");
    let settled = false;
    const timer = window.setTimeout(() => fail("Action Engine did not respond. Wait for READY and retry."), 10000);
    function fail(message: string) {
      if (settled) return;
      settled = true; clearTimeout(timer); socket.close(); reject(new Error(message));
    }
    socket.onopen = () => socket.send(JSON.stringify({ type: "hello", version: 1 }));
    socket.onerror = () => fail("Action Engine offline. Page edits and exports need no engine. For optional AI, start run_lite_actions.bat with your browser ID, or run_actions.bat --model lite for cached offline AI.");
    socket.onclose = () => fail("Action Engine disconnected.");
    socket.onmessage = event => {
      try {
        const descriptor = parseDescriptor(JSON.parse(event.data));
        if (settled) return;
        settled = true; clearTimeout(timer);
        socket.onmessage = null; socket.onerror = null; socket.onclose = null;
        resolve({ socket, descriptor });
      } catch (error) {
        fail(error instanceof Error ? error.message : "Invalid Action Engine descriptor.");
      }
    };
  });
}

// Inspect the destination without sending the user's command or any page data.
export async function inspectEngine(): Promise<EngineDescriptor> {
  const { socket, descriptor } = await connectEngine();
  socket.close();
  return descriptor;
}

function sameEngine(a: EngineDescriptor, b: EngineDescriptor): boolean {
  return a.mode === b.mode && a.provider === b.provider && a.model === b.model && a.local === b.local && a.requiresConsent === b.requiresConsent && a.requiresPairing === b.requiresPairing && JSON.stringify(a.routes) === JSON.stringify(b.routes) && a.freeOnly === b.freeOnly;
}

export async function generateText(
  expected: EngineDescriptor, mode: ActionKind, instruction: string, context: string,
  approval?: { confirmed: true; includePageContext: boolean; pairingCode: string; routeReviewed?: true },
  lifetime?: {assertLive:()=>void;signal:AbortSignal},
): Promise<ModelResult> {
  if (Array.from(instruction).length > 2000 || Array.from(context).length > 6000 || !instruction.trim()) throw new Error("Task exceeds the reviewed text limits.");
  if (expected.requiresConsent && (!approval?.confirmed || (!approval.includePageContext && context !== ""))) {
    throw new Error("Approve this provider and exact page-data scope before sending.");
  }
  if (expected.routes && approval?.routeReviewed !== true) throw new Error("Approve the full ordered provider group before sending.");
  if (expected.requiresPairing && (!approval?.pairingCode || approval.pairingCode.length > 128)) throw new Error("Enter the current local Action Engine pairing code before sending.");
  lifetime?.assertLive();
  const { socket, descriptor } = await connectEngine();
  try{lifetime?.assertLive();}catch(error){socket.close();throw error;}
  if (!sameEngine(descriptor, expected)) {
    socket.close();
    throw new Error("Action Engine destination changed. No task or page data was sent; review a new request.");
  }
  return new Promise((resolve, reject) => {
    const approvedRoutes = descriptor.routes ? resolveProviderRoutes(descriptor.routes, instruction) : undefined;
    let settled = false;
    const timer = window.setTimeout(() => finish("Generation timed out. No result confirmed; retry after checking the engine."), 120000);
    function finish(error?: string, result?: ModelResult) {
      if (settled) return;
      settled = true; clearTimeout(timer); lifetime?.signal.removeEventListener("abort",onAbort); socket.close();
      if (result) resolve(result); else reject(new Error(error || "Generation failed."));
    }
    const onAbort=()=>finish("Task cancelled because its panel ended.");
    lifetime?.signal.addEventListener("abort",onAbort,{once:true});
    if(lifetime?.signal.aborted){onAbort();return;}
    socket.onerror = () => finish("Action Engine connection failed.");
    socket.onclose = () => finish("Action Engine disconnected before it confirmed a result.");
    socket.onmessage = event => {
      try {
        lifetime?.assertLive();
        const reply = JSON.parse(event.data);
        const attempted = reply.attemptedProviders;
        const matched = approvedRoutes
          ? Array.isArray(attempted) && attempted.length >= 1 && attempted.length <= approvedRoutes.length &&
            attempted.every((r: any, i: number) => r?.provider === approvedRoutes[i].provider && r?.model === approvedRoutes[i].model) &&
            attempted[attempted.length-1].provider === reply.provider && attempted[attempted.length-1].model === reply.model
          : reply.model === descriptor.model && reply.provider === descriptor.provider;
        if (reply.ok !== true || typeof reply.text !== "string" || !reply.text.trim() || !matched || reply.mode !== descriptor.mode) {
          // Local server produces bounded, sanitized errors. Never display arbitrary provider payloads.
          finish(reply.ok === false && typeof reply.error === "string" ? reply.error.slice(0, 220) : "The engine returned no usable, matching result."); return;
        }
        const allowed = descriptor.mode === "local" ? ["local_model", "local_model_extractive", "extractive_fallback"] : ["shared_provider", "provider_extractive", "extractive_fallback"];
        if (!allowed.includes(reply.method)) { finish("Missing or mismatched result provenance."); return; }
        finish(undefined, { text: Array.from(reply.text).slice(0, 2000).join(""), model: reply.model, method: reply.method, timingMs: Number(reply.timingMs) || 0, engine: { ...descriptor, provider: reply.provider, model: reply.model }, ...(descriptor.routes ? { attemptedProviders: attempted } : {}) });
      } catch {
        finish("Invalid Action Engine response.");
      }
    };
    const consent = descriptor.requiresConsent ? { confirmed: true, provider: descriptor.provider, model: descriptor.model, includePageContext: approval!.includePageContext, ...(descriptor.routes ? { routes: approvedRoutes, freeOnly: true, instruction, context } : {}) } : undefined;
    try { lifetime?.assertLive();socket.send(JSON.stringify({ type: "generate", version: 1, mode, instruction, context, ...(consent ? { consent, pairingCode: approval!.pairingCode } : {}) })); }
    catch { finish("Action Engine closed before the task could be delivered."); }
  });
}
