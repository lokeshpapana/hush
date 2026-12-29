import type { ActionKind } from "./types";

export type EngineDescriptor = {
  mode: "local" | "shared";
  provider: "smollm2" | "groq" | "cloudflare" | "ollama";
  model: string;
  local: boolean;
  requiresConsent: boolean;
  requiresPairing: boolean;
};
export type ResultMethod = "local_model" | "local_model_extractive" | "extractive_fallback" | "shared_provider" | "provider_extractive";
export type ModelResult = { text: string; model: string; method: ResultMethod; timingMs: number; engine: EngineDescriptor };
export const providerLabel = (provider: EngineDescriptor["provider"]) => ({ smollm2: "Offline SmolLM2", groq: "Groq", cloudflare: "Cloudflare Workers AI", ollama: "Local Ollama" })[provider];

function parseDescriptor(reply: any): EngineDescriptor {
  if (!reply || reply.type !== "hello" || reply.version !== 1 || reply.ready !== true ||
      typeof reply.model !== "string" || !/^[A-Za-z0-9_./:@-]{1,180}$/.test(reply.model) ||
      !["smollm2", "groq", "cloudflare", "ollama"].includes(reply.provider)) {
    throw new Error("Unexpected Action Engine. No task or page data was sent; restart run_actions.bat.");
  }
  const localMode = reply.mode === "local" && reply.provider === "smollm2" && reply.local === true && reply.requiresConsent === false && reply.requiresPairing === false;
  const sharedMode = reply.mode === "shared" && ["groq", "cloudflare", "ollama"].includes(reply.provider) &&
    reply.local === (reply.provider === "ollama") && reply.requiresConsent === true && reply.requiresPairing === true;
  if (!localMode && !sharedMode) throw new Error("Unknown engine destination. No task or page data was sent.");
  return { mode: reply.mode, provider: reply.provider, model: reply.model, local: reply.local, requiresConsent: reply.requiresConsent, requiresPairing: reply.requiresPairing };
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
  return a.mode === b.mode && a.provider === b.provider && a.model === b.model && a.local === b.local && a.requiresConsent === b.requiresConsent && a.requiresPairing === b.requiresPairing;
}

export async function generateText(
  expected: EngineDescriptor, mode: ActionKind, instruction: string, context: string,
  approval?: { confirmed: true; includePageContext: boolean; pairingCode: string },
): Promise<ModelResult> {
  if (Array.from(instruction).length > 2000 || context.length > 6000 || !instruction.trim()) throw new Error("Task exceeds the reviewed text limits.");
  if (expected.requiresConsent && (!approval?.confirmed || (!approval.includePageContext && context !== ""))) {
    throw new Error("Approve this provider and exact page-data scope before sending.");
  }
  if (expected.requiresPairing && (!approval?.pairingCode || approval.pairingCode.length > 128)) throw new Error("Enter the current local Action Engine pairing code before sending.");
  const { socket, descriptor } = await connectEngine();
  if (!sameEngine(descriptor, expected)) {
    socket.close();
    throw new Error("Action Engine destination changed. No task or page data was sent; review a new request.");
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => finish("Generation timed out. No result confirmed; retry after checking the engine."), 120000);
    function finish(error?: string, result?: ModelResult) {
      if (settled) return;
      settled = true; clearTimeout(timer); socket.close();
      if (result) resolve(result); else reject(new Error(error || "Generation failed."));
    }
    socket.onerror = () => finish("Action Engine connection failed.");
    socket.onclose = () => finish("Action Engine disconnected before it confirmed a result.");
    socket.onmessage = event => {
      try {
        const reply = JSON.parse(event.data);
        if (reply.ok !== true || typeof reply.text !== "string" || !reply.text.trim() || reply.model !== descriptor.model || reply.provider !== descriptor.provider || reply.mode !== descriptor.mode) {
          // Local server produces bounded, sanitized errors. Never display arbitrary provider payloads.
          finish(reply.ok === false && typeof reply.error === "string" ? reply.error.slice(0, 220) : "The engine returned no usable, matching result."); return;
        }
        const allowed = descriptor.mode === "local" ? ["local_model", "local_model_extractive", "extractive_fallback"] : ["shared_provider", "provider_extractive", "extractive_fallback"];
        if (!allowed.includes(reply.method)) { finish("Missing or mismatched result provenance."); return; }
        finish(undefined, { text: Array.from(reply.text).slice(0, 2000).join(""), model: reply.model, method: reply.method, timingMs: Number(reply.timingMs) || 0, engine: descriptor });
      } catch {
        finish("Invalid Action Engine response.");
      }
    };
    const consent = descriptor.requiresConsent ? { confirmed: true, provider: descriptor.provider, model: descriptor.model, includePageContext: approval!.includePageContext } : undefined;
    try { socket.send(JSON.stringify({ type: "generate", version: 1, mode, instruction, context, ...(consent ? { consent, pairingCode: approval!.pairingCode } : {}) })); }
    catch { finish("Action Engine closed before the task could be delivered."); }
  });
}
