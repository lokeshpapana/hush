import type { ActionKind } from "./types";
export type ModelResult = { text: string; model: string; method: "local_model" | "local_model_extractive" | "extractive_fallback"; timingMs: number };
export async function generateLocal(mode: ActionKind, instruction: string, context: string): Promise<ModelResult> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket("ws://127.0.0.1:9138");
    let settled = false;
    let acknowledged = false;
    const timer = window.setTimeout(() => stop("Local model timed out. Retry the task."), 120000);
    function stop(error?: string, result?: ModelResult) {
      if (settled) return;
      settled = true; clearTimeout(timer); socket.close();
      if (result) resolve(result); else reject(new Error(error || "Local model failed."));
    }
    socket.onopen = () => socket.send(JSON.stringify({ type: "hello", version: 1 }));
    socket.onerror = () => stop("Local Action Engine offline. Run run_actions.bat and wait for READY.");
    socket.onclose = () => stop("Local Action Engine disconnected.");
    socket.onmessage = event => {
      try {
        const reply = JSON.parse(event.data);
        if (!acknowledged) {
          if (reply.type !== "hello" || reply.version !== 1 || reply.local !== true || reply.ready !== true) {
            stop("Unexpected engine. Page data was not sent."); return;
          }
          acknowledged = true;
          socket.send(JSON.stringify({ type: "generate", version: 1, mode, instruction: instruction.slice(0, 2000), context: context.slice(0, 6000) }));
          return;
        }
        if (reply.ok !== true || typeof reply.text !== "string" || !reply.text.trim() || typeof reply.model !== "string") {
          stop(reply.error || "The local model returned no usable text."); return;
        }
        if (!["local_model", "local_model_extractive", "extractive_fallback"].includes(reply.method)) { stop("Missing local result provenance."); return; }
        stop(undefined, { text: reply.text.slice(0, 2000), model: reply.model, method: reply.method, timingMs: Number(reply.timingMs) || 0 });
      } catch {
        stop("Invalid local-engine response.");
      }
    };
  });
}
