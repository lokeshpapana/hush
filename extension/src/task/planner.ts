import type { Field, Mutation, Plan, Snapshot } from "./types";

const cleanLabel = (s: string) => s.trim().normalize("NFC").replace(/^["']|["']$/g, "").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

// Treat file creation as an explicit output action, not a word anywhere in the topic.
// E.g. "Explain how to save a page" is not a request to create a file.
function modelPlan(mode: Extract<Plan, { kind: "model" }>["mode"], text: string): Plan {
  const trailingExport = /(?:[;,\n]\s*|\s+(?:and(?:\s+then)?|then)\s+)(?:please\s+)?(?:save|download|export)(?:\s+(?:it|this|that|the\s+(?:draft|summary|result|answer|response|text)))?(?:\s+(?:as|to)\s+(?:a\s+)?(?:plain\s+)?(?:text|txt)(?:\s+file)?)?\s*[.!?]?$/i;
  const textFile = /\s+as\s+(?:a\s+)?(?:downloadable\s+)?(?:plain\s+)?(?:text|txt)\s+file\s*[.!?]?$/i;
  const withoutExport = text.replace(trailingExport, "");
  // Plain "as a text file" is often part of an explanation/question's topic.
  // Require "downloadable" or an explicit save action for those modes.
  const fileOutput = mode === "draft_text" || mode === "draft_reply" || mode === "summary" ||
    /\bas\s+(?:a\s+)?downloadable\s+(?:plain\s+)?(?:text|txt)\s+file\s*[.!?]?$/i.test(withoutExport);
  const instruction = (fileOutput ? withoutExport.replace(textFile, "") : withoutExport).trim();
  return { kind: "model", mode, instruction: instruction || text, saveRequested: !!instruction && instruction !== text };
}

export function planTask(raw: string): Plan {
  const text = raw.trim().replace(/^(?:(?:can|could|would) you|i need you to|i want you to)\s+/i, "");
  if (!text) return { kind: "unknown", reason: "Enter one task, or choose a quick action." };
  if (Array.from(text).length > 2000) return { kind: "unknown", reason: "Keep requests under 2,000 characters." };
  const control = text.toLowerCase().replace(/[.!]$/, "");
  if (["apply", "undo", "save", "copy"].includes(control)) {
    return { kind: "control", name: control as "apply" | "undo" | "save" | "copy" };
  }
  // Imperative submissions and other unsupported actions are never delegated to the model.
  if (/^(?:please\s+)?(?:send(?!\s+(?:a\s+)?draft)|submit|click|buy|purchase|delete|pay|log\s*in|sign\s*in|authorize|approve|post|publish|navigate|open\s+.*(?:https?:|website))/i.test(text)) {
    return { kind: "unknown", reason: "Hush can prepare a draft, edit a reviewed text field, or save a page artifact. It never submits, sends, clicks, purchases, or signs in." };
  }
  // Explicit exact-value writes. Multi-field commands use semicolons/newlines and repeat fill/set.
  const clauses = text.split(/(?:;|\n)\s*(?=(?:please\s+)?(?:fill|set)\s+)/i);
  const assignments = clauses.map(clause => {
    const m = clause.match(/^(?:please\s+)?(?:fill|set)\s+("[^"]+"|'[^']+'|[^"'].+?|[^"'])\s*(?:=|\bwith\b|\bto\b)\s*([\s\S]+)$/i);
    if (!m) return null;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    return { label: m[1].trim(), value };
  });
  if (assignments.every(a => a !== null)) return { kind: "fill", assignments: assignments as { label: string; value: string }[] };
  if (/^(?:please\s+)?(?:extract|export|save|download)\b.*\btable\b/i.test(text)) {
    const selection = text.match(/\btable\s+(\d+)\b/i);
    return { kind: "table", choice: selection ? Number(selection[1]) : undefined };
  }
  if (/^(?:please\s+)?(?:extract|save|download|export)\s+(?:the\s+)?(?:page|article|selected|visible)\s+(?:text|content)\b/i.test(text)) return { kind: "page_text" };
  if (/\b(?:summari[sz]e|summary)\b/i.test(text)) return modelPlan("summary", text);
  if (/\bexplain\b/i.test(text)) return modelPlan("explain", text);
  if (/^(?:please\s+)?(?:draft|compose|write|prepare)\b.*\b(?:reply|response|message)\b/i.test(text)) return modelPlan("draft_reply", text);
  if (/^(?:please\s+)?(?:draft|compose|write|prepare)\b/i.test(text)) return modelPlan("draft_text", text);
  if (/^(?:please\s+)?(?:what|where|when|why|who|how|which|can you explain|answer)\b/i.test(text)) return modelPlan("answer", text);
  return { kind: "unknown", reason: 'Try "Fill Feedback with Great workshop", "Draft a reply...", "Summarize this page", or "Export table".' };
}

export function matchField(snapshot: Snapshot, label: string): Field | null {
  const normalized = cleanLabel(label);
  if (!normalized) return null;
  const matches = snapshot.fields.filter(field => cleanLabel(field.label) === normalized);
  return matches.length === 1 ? matches[0] : null;
}

export function resolveAssignments(snapshot: Snapshot, assignments: { label: string; value: string }[]): { mutations: Mutation[]; error?: string } {
  const mutations: Mutation[] = [];
  for (const assignment of assignments) {
    const field = matchField(snapshot, assignment.label);
    if (!field) return { mutations: [], error: `No unique editable field named "${assignment.label}". No changes made.` };
    if (mutations.some(m => m.fieldId === field.id)) return { mutations: [], error: "Each field may appear only once. No changes made." };
    if (!assignment.value || Array.from(assignment.value).length > 2000) return { mutations: [], error: "Use a nonempty value of at most 2,000 characters. No changes made." };
    mutations.push({ fieldId: field.id, value: assignment.value });
  }
  return { mutations };
}
