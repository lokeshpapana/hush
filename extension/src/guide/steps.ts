export type GuideStep =
  | { kind: "scroll"; direction: "up" | "down" }
  | { kind: "point" | "click"; label: string }
  | { kind: "fill"; label: string; value: string };

export type GuidePreview = { ok: true; token: string; pageKey: string; description: string; step: GuideStep }
  | { ok: false; error: string };
export type GuideResult = { ok: true; description: string; undoId?: string }
  | { ok: false; error: string };

const exactLabel = (text: string) => text.trim().replace(/^["']|["']$/g, "").trim();
export const normalizedLabel = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

export function validateStep(step: unknown): step is GuideStep {
  if (!step || typeof step !== "object") return false;
  const s = step as Record<string, unknown>;
  if (s.kind === "scroll") return Object.keys(s).length === 2 && (s.direction === "up" || s.direction === "down");
  if (!["point", "click", "fill"].includes(String(s.kind)) || typeof s.label !== "string"
      || !s.label.trim() || Array.from(s.label).length > 120 || /[\r\n]/.test(s.label)) return false;
  if (s.kind !== "fill") return Object.keys(s).length === 2;
  return Object.keys(s).length === 3 && typeof s.value === "string" && !!s.value.trim()
    && Array.from(s.value).length <= 2000;
}

/** Deliberately deterministic. Website text and model output cannot issue steps. */
export function parseSteps(raw: string): { steps: GuideStep[]; error?: string } {
  if (!raw.trim() || Array.from(raw).length > 4000) {
    return { steps: [], error: "Enter up to 4,000 characters of explicit steps." };
  }
  const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (lines.length > 8) return { steps: [], error: "Use no more than eight steps." };
  const steps: GuideStep[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/^\d{1,2}[.)]\s*/, "").replace(/^please\s+/i, "");
    let step: GuideStep | undefined;
    const scroll = /^scroll\s+(up|down)(?:\s+one\s+screen)?[.!]?$/i.exec(line);
    const point = /^(point\s+to|click)\s+(.+)$/i.exec(line);
    const fill = /^(?:fill|set)\s+("[^"]+"|'[^']+'|.+?)\s*(?:=|\bwith\b|\bto\b)\s*(.+)$/i.exec(line);
    if (scroll) step = { kind: "scroll", direction: scroll[1].toLowerCase() as "up" | "down" };
    else if (point) step = { kind: point[1].toLowerCase().startsWith("point") ? "point" : "click", label: exactLabel(point[2]) };
    else if (fill) {
      const value = fill[2].trim();
      step = { kind: "fill", label: exactLabel(fill[1]), value: /^["'].*["']$/.test(value) ? value.slice(1, -1) : value };
    }
    if (!validateStep(step)) return { steps: [], error: `Step ${i+1} is unsupported. Use Scroll up/down, Point to a label, Click a tab or details control, or Fill a field with exact text.` };
    steps.push(step);
  }
  return { steps };
}

export function describeStep(step: GuideStep): string {
  if (step.kind === "scroll") return "Scroll " + step.direction + " one screen";
  if (step.kind === "fill") return `Fill "${step.label}" with "${step.value}"`;
  return `${step.kind === "click" ? "Click" : "Point to"} "${step.label}"`;
}
