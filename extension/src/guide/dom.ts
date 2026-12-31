import { scan, apply, reviewedFieldElement, visibleForGuide } from "../task/dom";
import { matchField } from "../task/planner";
import {textOnlyEdition,designReviewEdition} from "../task/textEdition";
import { describeStep, normalizedLabel, validateStep, type GuideStep, type GuidePreview, type GuideResult } from "./steps";

type ClickTarget = { element: HTMLElement; read: () => boolean; initial: boolean; expected: boolean };
type Prepared = {
  token: string; href: string; deadline: number; step: GuideStep;
  target?: HTMLElement; click?: ClickTarget;
  field?: { snapshotId: string; fieldId: string };
};
let pending: Prepared | null = null;
let cursorHost: HTMLElement | null = null;
let expiry: ReturnType<typeof setTimeout> | undefined;
let operating = false;
const TTL = 25_000;
const randomToken = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8,"0")).join("");
const documentNonce = randomToken();
const pageKey = () => documentNonce + "|" + location.href;
const BLOCKED = /(?:\b(?:send|submit|delete|remove|purchase|buy|pay|checkout|order|transfer|publish|post|approve|authorize|sign[- ]?in|log[- ]?in|register|password|credential|account|subscribe|unsubscribe|cancel|confirm|accept|download|upload|grant|install|reset|save|share|payment|billing|bank|token|otp|api.?key)\b)/i;

// The static practice site intentionally embeds its synthetic fixture. This
// build-time exception is absent from every browser extension distribution.
declare const __HUSH_SYNTHETIC_FIXTURE__:boolean;
function withinHostedPracticeFixture():boolean {
  if(typeof __HUSH_SYNTHETIC_FIXTURE__==="undefined"||!__HUSH_SYNTHETIC_FIXTURE__)return false;
  try{return window.top===window.parent&&window.parent!==window&&window.parent.location.origin===location.origin&&
      ["/fixture","/fixture.html"].includes(location.pathname)&&window.frameElement?.id==="fixture"&&
      chrome.runtime.id==="synthetic-cloud-preview";}catch{return false;}
}
function ordinaryPage(): boolean {
  if ((window.top !== window&&!withinHostedPracticeFixture()) || document.visibilityState !== "visible" || !["http:", "https:"].includes(location.protocol)) return false;
  return !["chromewebstore.google.com", "addons.mozilla.org", "microsoftedge.microsoft.com"].includes(location.hostname)
    && !(location.hostname === "chrome.google.com" && location.pathname.startsWith("/webstore"));
}
function label(el: HTMLElement): string {
  const by = el.getAttribute("aria-labelledby")?.split(/\s+/).map(id => document.getElementById(id)?.textContent || "").join(" ");
  return (el.getAttribute("aria-label") || by || el.innerText || el.textContent || "").normalize("NFC").replace(/\s+/g, " ").trim();
}
function genuineControl(el: HTMLElement): ClickTarget | null {
  const fullLabel = label(el);
  if (!fullLabel || Array.from(fullLabel).length > 120 || !visibleForGuide(el) || el.closest("form, [inert], [aria-disabled='true'], [contenteditable]") || BLOCKED.test(fullLabel)) return null;
  if (el instanceof HTMLButtonElement && (el.disabled || el.type !== "button" || el.form || el.hasAttribute("form"))) return null;
  if (el.tagName === "SUMMARY" && el.parentElement instanceof HTMLDetailsElement
      && el.parentElement.querySelector("summary") === el) {
    const details = el.parentElement;
    const initial = details.open;
    return { element: el, read: () => details.open, initial, expected: !initial };
  }
  if (!(el instanceof HTMLButtonElement)) return null;
  const controlId = el.getAttribute("aria-controls");
  if (!controlId || /\s/.test(controlId) || !document.getElementById(controlId)) return null;
  if (el.getAttribute("role") === "tab" && el.closest("[role='tablist']") && el.getAttribute("aria-selected") === "false") {
    return { element: el, initial: false, expected: true, read: () => el.getAttribute("aria-selected") === "true" };
  }
  const expanded = el.getAttribute("aria-expanded");
  if (expanded === "true" || expanded === "false") {
    const initial = expanded === "true";
    return { element: el, initial, expected: !initial, read: () => el.getAttribute("aria-expanded") === "true" };
  }
  return null;
}
function exactTarget(name: string, action: "point" | "click"): HTMLElement | null {
  const selector = action === "click"
    ? "summary, button[type='button'][role='tab'], button[type='button'][aria-expanded][aria-controls]"
    : "h1,h2,h3,h4,h5,h6,[role='heading'],summary,button[type='button'][role='tab'],button[type='button'][aria-expanded][aria-controls]";
  const nodes = [...document.querySelectorAll<HTMLElement>(selector)];
  if (nodes.length > 300 || Array.from(normalizedLabel(name)).length > 120) return null;
  // Count ambiguity before filtering for permitted state; never choose one
  // of two identically named controls even if only one is eligible.
  const matches = nodes.filter(el => {
    const complete = label(el);
    return !!complete && Array.from(complete).length <= 120 && visibleForGuide(el) && normalizedLabel(complete) === normalizedLabel(name);
  });
  if (matches.length !== 1 || BLOCKED.test(label(matches[0]))) return null;
  return action === "point" || genuineControl(matches[0]) ? matches[0] : null;
}
function clearCursor() {
  if (expiry) clearTimeout(expiry);
  expiry = undefined;
  cursorHost?.remove();
  cursorHost = null;
}
function clearPreview() { pending = null; clearCursor(); }

function reveal(target?: HTMLElement) {
  if (target) target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" as ScrollBehavior });
}
function showCursor(target: HTMLElement | undefined, note: string, duration = TTL) {
  clearCursor();
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.setAttribute("data-hush-guide-cursor", "true");
  host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important;display:block!important;";
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
   .cursor{position:fixed;box-sizing:border-box;width:30px;height:30px;border:2px solid #8de7cb;border-radius:50%;background:rgba(33,125,111,.27);box-shadow:0 0 0 5px rgba(87,209,176,.16),0 3px 14px #152b3488;transition:top .14s,left .14s;pointer-events:none}
   .frame{position:fixed;box-sizing:border-box;border:2px solid #8de7cb;border-radius:7px;background:rgba(92,223,185,.07);box-shadow:0 0 18px #79f3cc45;pointer-events:none}
   .badge{position:fixed;max-width:min(320px,80vw);padding:8px 12px;border-radius:12px;background:rgba(18,36,44,.77);border:1px solid rgba(184,255,231,.5);color:#f4fffc;font:600 12px/1.4 system-ui,sans-serif;backdrop-filter:blur(12px);box-shadow:0 6px 22px #0b182b50;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  `;
  const cursor = document.createElement("div"); cursor.className = "cursor";
  const frame = document.createElement("div"); frame.className = "frame";
  const badge = document.createElement("div"); badge.className = "badge"; badge.textContent = note.slice(0, 120);
  shadow.append(style, frame, cursor, badge);
  const r = target?.getBoundingClientRect();
  const x = r ? Math.max(16, Math.min(innerWidth - 16, (r.left + r.right) / 2)) : innerWidth / 2;
  const y = r ? Math.max(16, Math.min(innerHeight - 16, (r.top + r.bottom) / 2)) : innerHeight / 2;
  cursor.style.left = `${x-15}px`; cursor.style.top = `${y-15}px`;
  badge.style.left = `${Math.max(8, Math.min(innerWidth - 210, x+22))}px`;
  badge.style.top = `${Math.max(8, Math.min(innerHeight - 44, y+20))}px`;
  if (r) {
    frame.style.left = `${Math.max(0,r.left)}px`; frame.style.top = `${Math.max(0,r.top)}px`;
    frame.style.width = `${Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.left))}px`;
    frame.style.height = `${Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top))}px`;
  } else frame.style.display = "none";
  document.documentElement.append(host); cursorHost = host;
  expiry = setTimeout(() => { if (cursorHost === host) clearPreview(); }, duration);
}
function inViewUnobstructed(el: HTMLElement): boolean {
  if (!visibleForGuide(el)) return false;
  const rect = el.getBoundingClientRect();
  const x = Math.max(rect.left, 0) + (Math.min(rect.right, innerWidth) - Math.max(rect.left, 0)) / 2;
  const y = Math.max(rect.top, 0) + (Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0)) / 2;
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
  const top = document.elementFromPoint(x, y);
  return !!top && (top === el || el.contains(top));
}

export async function previewStep(raw: unknown, expectedPageKey?: string): Promise<GuidePreview> {
  if (operating) return { ok: false, error: "Another reviewed step is running." };
  clearPreview();
  if (!ordinaryPage() || !validateStep(raw)) return { ok: false, error: "This page or step is unsupported." };
  if (expectedPageKey != null && expectedPageKey !== pageKey()) return { ok: false, error: "The guide cannot continue on a changed document or URL." };
  const step = raw;
  const token = randomToken();
  const prepared: Prepared = { token, href: location.href, deadline: Date.now() + TTL, step };
  if (step.kind === "fill") {
    const snapshot = scan();
    const f = matchField(snapshot, step.label);
    if (!f) return { ok: false, error: "No unique eligible text field. No edit made." };
    const target = reviewedFieldElement(snapshot.id, f.id);
    if (!target) return { ok: false, error: "The text field changed or is ineligible." };
    prepared.target = target; prepared.field = { snapshotId: snapshot.id, fieldId: f.id };
  } else if (step.kind !== "scroll") {
    const target = exactTarget(step.label, step.kind);
    if (!target) return { ok: false, error: "No unique permitted target. Clicks are limited to ordinary tabs and disclosure controls, outside forms." };
    prepared.target = target;
    if (step.kind === "click") {
      const control = genuineControl(target);
      if (!control) return { ok: false, error: "This control is not permitted." };
      prepared.click = control;
    }
  }
  reveal(prepared.target);
  if (prepared.href !== location.href || !ordinaryPage() ||
      (prepared.target && !inViewUnobstructed(prepared.target))) {
    return { ok: false, error: "The page changed or the target is obscured. No step executed." };
  }
  pending = prepared;
  showCursor(prepared.target, "Review: " + (step.kind === "fill" ? step.label : describeStep(step)));
  return { ok: true, token, pageKey: pageKey(), description: describeStep(step), step };
}

export async function executeStep(token: string): Promise<GuideResult> {
  if (operating) return { ok: false, error: "Another reviewed step is running." };
  const p = pending;
  // A token is single use, including unsuccessful execution.
  clearPreview();
  if (!p || p.token !== token || p.deadline < Date.now() || p.href !== location.href || !ordinaryPage())
    return { ok: false, error: "Review expired, page changed or tab is inactive. No step executed." };
  operating = true;
  try {
    const s = p.step;
    if (s.kind === "scroll") {
      const before = window.scrollY;
      window.scrollBy({ top: Math.round(innerHeight * .75) * (s.direction === "up" ? -1 : 1), behavior: "instant" as ScrollBehavior });
      await new Promise(r => setTimeout(r, 50));
      if (location.href !== p.href || !ordinaryPage()) return { ok: false, error: "Page or tab changed after scrolling. Sequence stopped." };
      if (Math.abs(window.scrollY - before) < 1) return { ok: false, error: "No document scroll occurred; possibly at the edge or a nested scroll region." };
      showCursor(undefined, "Scrolled " + s.direction, 2200);
      return { ok: true, description: "Document scrolled " + s.direction + "." };
    }
    const target = p.target;
    if (!target || !inViewUnobstructed(target)) return { ok: false, error: "Target is gone or obscured; no step executed." };
    if (s.kind === "point") {
      if (exactTarget(s.label, "point") !== target) return { ok: false, error: "The reviewed target changed." };
      showCursor(target, "Located: " + s.label, 2200);
      return { ok: true, description: "Located and highlighted the reviewed target." };
    }
    if (s.kind === "fill") {
      const f = p.field;
      if (!f || reviewedFieldElement(f.snapshotId, f.fieldId) !== target)
        return { ok: false, error: "The reviewed field changed. No edit made." };
      const r = await apply(f.snapshotId, [{ fieldId: f.fieldId, value: s.value }]);
      if (!r.ok || !r.undoId) return { ok: false, error: r.error || "No edit verified." };
      showCursor(target, "Edited: " + s.label, 2200);
      return { ok: true, description: "Text edited and read back; Hush did not submit the form.", undoId: r.undoId };
    }
    const current = genuineControl(target);
    if (!p.click || !current || exactTarget(s.label, "click") !== target ||
        current.initial !== p.click.initial || current.expected !== p.click.expected) {
      return { ok: false, error: "The reviewed control changed. No click executed." };
    }
    target.click();
    await new Promise(r => setTimeout(r, 100));
    if (location.href !== p.href || !ordinaryPage()) return { ok: false, error: "The website changed after the click. Inspect the page; sequence stopped." };
    if (!target.isConnected || current.read() !== current.expected) return { ok: false, error: "A click was attempted but the expected state was not verified. Inspect the page; sequence stopped." };
    showCursor(target, "Opened: " + s.label, 2200);
    return { ok: true, description: "Reviewed control clicked; expected expanded/selected state verified." };
  } catch { return { ok: false, error: "Unable to verify the step. Inspect the page; sequence stopped." }; }
  finally { operating = false; }
}

export function discoverGuideTargets(): { ok: boolean; labels?: string; error?: string } {
  if (!ordinaryPage() || operating) return { ok: false, error: "No eligible active page." };
  // Labels only, no full page text, form values, screenshots, URL or history.
  const snapshot = scan();
  const fields = snapshot.fields.map(f=>f.label).filter(l=>!BLOCKED.test(l));
  const controls = [...document.querySelectorAll<HTMLElement>("summary,button[type='button'][role='tab'],button[type='button'][aria-expanded][aria-controls]")];
  const permitted = controls.length <= 300 ? controls.filter(el=>exactTarget(label(el),"click")===el).map(label) : [];
  const points = [...document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,[role='heading']")];
  const headings = points.length <= 300 ? points.filter(el=>exactTarget(label(el),"point")===el).map(label) : [];
  const labels = JSON.stringify({ headings: headings.slice(0,12), controls: permitted.slice(0,12), fields: fields.slice(0,20) });
  return {ok:true, labels: Array.from(labels).slice(0,4000).join("")};
}

export function registerGuideHandlers() {
  const global = globalThis as typeof globalThis & { __hushGuideInstalled?: boolean };
  if (global.__hushGuideInstalled) return;
  global.__hushGuideInstalled = true;
  document.addEventListener("keydown", e => { if (e.key === "Escape") clearPreview(); }, true);
  window.addEventListener("pagehide", clearPreview);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") clearPreview(); });
  const api = (globalThis as typeof globalThis & { browser?: typeof chrome }).browser ?? chrome;
  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender.id !== api.runtime.id || !msg || typeof msg.type !== "string") return false;
    if((textOnlyEdition||designReviewEdition)&&msg.type==="HUSH_TASK_POINT"){const target=ordinaryPage()&&typeof msg.snapshotId==="string"&&typeof msg.fieldId==="string"?reviewedFieldElement(msg.snapshotId,msg.fieldId):null;if(!target){sendResponse({ok:false});return false;}reveal(target);showCursor(target,"Review this field");sendResponse({ok:true});return false;}
    if((textOnlyEdition||designReviewEdition)&&msg.type==="HUSH_TASK_CURSOR_CLEAR"){if(!pending)clearCursor();sendResponse({ok:true});return false;}
    if (msg.type === "HUSH_GUIDE_DISCOVER") {
      try { sendResponse(discoverGuideTargets()); } catch { sendResponse({ok:false,error:"Could not inspect safe labels."}); }
      return false;
    }
    if (msg.type === "HUSH_GUIDE_PREVIEW") {
      previewStep(msg.step, msg.expectedPageKey).then(sendResponse).catch(() => sendResponse({ok:false,error:"Preview failed."})); return true;
    }
    if (msg.type === "HUSH_GUIDE_EXECUTE") {
      executeStep(msg.token).then(sendResponse).catch(() => sendResponse({ok:false,error:"Step failed."})); return true;
    }
    if (msg.type === "HUSH_GUIDE_CANCEL") { clearPreview(); sendResponse({ok:true}); return false; }
    return false;
  });
}
