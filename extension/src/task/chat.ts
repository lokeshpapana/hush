// Chat-only route. Deliberately imports only the bounded text engine, never page actions or speech.
import { inspectEngine, generateText, type EngineDescriptor } from "./model";
export type ChatTurn = { text: string; engine: EngineDescriptor };
export async function prepareChat(text: string, inspect=inspectEngine): Promise<ChatTurn> {
  const message=text.trim();
  if (!message || Array.from(message).length>2000) throw new Error("Enter 1–2,000 characters of chat text.");
  return { text: message, engine: await inspect() };
}
export async function sendChat(turn: ChatTurn, pairingCode?: string, generate=generateText) {
  if (turn.engine.requiresConsent && !pairingCode?.trim()) throw new Error("Approve this exact chat message and enter the local pairing code first.");
  const approval=turn.engine.requiresConsent ? {confirmed:true as const,includePageContext:false,pairingCode:pairingCode!.trim(),...(turn.engine.routes ? {routeReviewed:true as const} : {})} : undefined;
  return generate(turn.engine,"chat",turn.text,"",approval);
}
