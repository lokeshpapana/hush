// ═══════════════════════════════════════════════════════════
// HUSH — Content Script (Stage 1: DOM Extraction)
// Injected into the active tab when user presses Ctrl+Shift+H.
// Reads the DOM. No pixels, no OCR, no vision model needed.
// ═══════════════════════════════════════════════════════════

import type { PageContext, FormField, Form, ChatMessage } from "./lib/types";
import { registerTaskHandlers, visibleForGuide } from "./task/dom";
import { registerGuideHandlers } from "./guide/dom";

const LEGACY_BLOCKED = /(?:password|passcode|verification.?code|otp\b|pin\b|security.?code|token|secret|api.?key|credit.?card|debit.?card|cvv|cvc|bank|account.?number|aadhaar|ssn\b|social.?security|date.?of.?birth|dob\b|e.?mail|phone|mobile|address|postal|zip.?code|passport|username|user.?name|full.?name|first.?name|last.?name|legal.?name|salary|login)/i;
const LEGACY_ACTION_BLOCKED = /\b(?:send|submit|pay|buy|purchase|delete|remove|authorize|approve|sign.?in|log.?in|publish|register|accept)\b/i;
function credentialPage() {
  return [...document.querySelectorAll<HTMLInputElement>("input")].some(el=>visibleForGuide(el) &&
    (el.type==="password" || /(?:one-time-code|password)/i.test(el.autocomplete) ||
     /(?:password|passcode|verification.?code|one.?time.?code|otp\b)/i.test([el.id,el.name,findLabel(el)].join(" "))));
}
let reviewedLegacy: {href:string; targets:Map<string,{element:HTMLElement; before:string|null}>} | null = null;
function legacyTarget(id: string): HTMLElement|null {
  if (!id || id.length>200) return null;
  const ids = [...document.querySelectorAll<HTMLElement>("[id]")].filter(el=>el.id===id);
  if (ids.length===1) return ids[0];
  if (ids.length>1) return null;
  const names = [...document.getElementsByName(id)].filter((el):el is HTMLElement=>el instanceof HTMLElement);
  return names.length===1?names[0]:null;
}
function legacyValue(el:HTMLElement):string|null{
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value:null;
}
export function extractPageContext(isLocal = false): PageContext {
  reviewedLegacy=null;
  if (credentialPage()) throw new Error("This page contains a credential or verification field. Continue manually.");
  const ctx: PageContext = {
    url: window.location.href,
    title: document.title,
    detectedType: "unknown",
    timestamp: Date.now(),
    forms: [],
    chatMessages: [],
    selectedText: window.getSelection()?.toString() || null,
    visibleText: extractVisibleText(),
    pageSignals: extractPageSignals(),
    isLocal,
  };

  const forms = findAllForms();
  const chats = findChatMessages();

  if (forms.length > 0) {
    ctx.detectedType = "form";
    ctx.forms = forms;
  } else if (chats.length > 0) {
    ctx.detectedType = "chat";
    ctx.chatMessages = chats;
  } else if (isArticle()) {
    ctx.detectedType = "article";
    ctx.visibleText = extractArticleText();
  } else if (isCodePage()) {
    ctx.detectedType = "code";
    ctx.visibleText = extractCodeText();
  }

  const targets = new Map<string,{element:HTMLElement;before:string|null}>();
  for(const f of ctx.forms.flatMap(form=>form.fields)){
    const el=legacyTarget(f.id);
    if(el && !isIgnored(el) && !targets.has(f.id))targets.set(f.id,{element:el,before:legacyValue(el)});
  }
  reviewedLegacy={href:location.href,targets};
  return ctx;
}

export function autoFillForm(suggestions: { fieldId: string; value: string | number }[]): { filled: number; errors: string[] } {
  let filled = 0;
  const errors: string[] = [];
  const reviewed=reviewedLegacy;
  reviewedLegacy=null;
  if(!reviewed || reviewed.href!==location.href || credentialPage() ||
     !Array.isArray(suggestions) || suggestions.length>20 || document.visibilityState!=="visible") {
    return {filled:0, errors:["The reviewed page is unavailable or contains a credential field. Continue manually."]};
  }
  const seen=new Set<string>();
  for (const s of suggestions) {
    try {
      if(!s || typeof s.fieldId!=="string" || seen.has(s.fieldId) || (typeof s.value!=="string" && typeof s.value!=="number")) {errors.push("Invalid or duplicate suggestion.");continue;}
      seen.add(s.fieldId);
      const target=reviewed.targets.get(s.fieldId);
      const el=legacyTarget(s.fieldId);
      if(!target || !el || el!==target.element || location.href!==reviewed.href || isIgnored(el) || target.before!==legacyValue(el)) {
        errors.push("A reviewed field changed or is sensitive. No edit made to that field.");continue;
      }
      const value=String(s.value);
      if(Array.from(value).length>2000) {errors.push("Suggestion exceeds the value limit.");continue;}
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        if(el instanceof HTMLInputElement && !["text","number"].includes(el.type)) {errors.push("This field type requires manual input.");continue;}
        if(el.maxLength>=0 && value.length>el.maxLength) {errors.push("Value exceeds this field's limit.");continue;}
        el.value=value;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        if(legacyValue(el)===value)filled++;else errors.push("Site did not retain the suggestion.");
      } else if (el instanceof HTMLSelectElement) {
        if(![...el.options].some(o=>o.value===value&&!o.disabled)) {errors.push("No matching enabled option.");continue;}
        el.value=value;
        el.dispatchEvent(new Event("change", { bubbles: true }));
        if(legacyValue(el)===value)filled++;else errors.push("Site did not retain the selection.");
      } else if (isRatingWidget(el)) {
        if(clickRating(el, Number(s.value)))filled++;else errors.push("Rating selection was unsupported or unverified.");
      }
    } catch { errors.push("An edit could not be verified."); }
  }
  return { filled, errors };
}

function findAllForms(): Form[] {
  const forms: Form[] = [];
  document.querySelectorAll("form").forEach((formEl) => {
    forms.push(extractForm(formEl));
  });
  if (forms.length === 0) {
    const container = document.querySelector('[class*="form"], [class*="feedback"], [class*="survey"], [id*="form"], [id*="feedback"]');
    if (container instanceof HTMLElement) forms.push(extractForm(container));
  }
  return forms;
}

function extractForm(container: HTMLElement): Form {
  const fields: FormField[] = [];
  const formTitle = container.querySelector("h1, h2, h3, .form-title, legend")?.textContent?.trim() || document.title;

  container.querySelectorAll('input[type="text"], input[type="email"], input[type="number"], input:not([type])').forEach((el) => {
    if (el instanceof HTMLInputElement && !isIgnored(el)) {
      fields.push({ type: "text", label: findLabel(el), name: el.name || el.id, placeholder: el.placeholder, currentValue: el.value, required: el.required, id: el.id || el.name || `hush_field_${fields.length}` });
    }
  });

  container.querySelectorAll("textarea").forEach((el) => {
    if (el instanceof HTMLTextAreaElement && !isIgnored(el)) {
      fields.push({ type: "textarea", label: findLabel(el), name: el.name || el.id, placeholder: el.placeholder, currentValue: el.value, required: el.required, id: el.id || el.name || `hush_field_${fields.length}` });
    }
  });

  container.querySelectorAll("select").forEach((el) => {
    if (el instanceof HTMLSelectElement && !isIgnored(el)) {
      fields.push({ type: "select", label: findLabel(el), name: el.name || el.id, options: Array.from(el.options).map(o => o.text), required: el.required, id: el.id || el.name || `hush_field_${fields.length}` });
    }
  });

  container.querySelectorAll('[class*="rating"], [class*="star"], .likert, [role="radiogroup"]').forEach((el) => {
    if (el instanceof HTMLElement && !isIgnored(el)) {
      fields.push({ type: "rating", label: findLabel(el) || findNearestQuestion(el), name: el.getAttribute("data-name") || el.id || "", ratingScale: detectRatingScale(el), required: false, id: el.id || `hush_field_${fields.length}` });
    }
  });

  return { fields, formTitle };
}

function findChatMessages(): ChatMessage[] {
  const messages: ChatMessage[] = [];
  document.querySelectorAll('[data-pre-plain-text]').forEach((el) => {
    const textEl = el.querySelector(".selectable-text, .copyable-text, [dir]");
    if (textEl) {
      const pre = el.getAttribute("data-pre-plain-text") || "";
      const sender = pre.replace(/[\[\]\d\/,:APM ]/g, "").trim();
      messages.push({ sender: sender || "Unknown", text: textEl.textContent?.trim()?.slice(0, 500) || "" });
    }
  });
  if (messages.length === 0) {
    document.querySelectorAll('[class*="message"], [class*="chat"] [class*="text"]').forEach((el) => {
      const text = el.textContent?.trim();
      if (text && text.length > 5 && text.length < 2000) messages.push({ sender: "User", text: text.slice(0, 500) });
    });
  }
  return messages.slice(-10);
}

function isArticle(): boolean { return !!(document.querySelector("article") || document.querySelector('[class*="blog"], [class*="article"], [class*="post"]') || (document.querySelectorAll("p").length > 3 && !findAllForms().length)); }
function isCodePage(): boolean { return !!(window.location.hostname.includes("github.com") || window.location.hostname.includes("stackoverflow.com") || document.querySelector("pre, code, .highlight")); }

function extractArticleText(): string {
  const article = document.querySelector("article, main, .content, .post");
  if (article) return article.textContent?.trim()?.slice(0, 3000) || "";
  const body = document.body.cloneNode(true) as HTMLElement;
  body.querySelectorAll("nav, header, footer, aside, script, style, .sidebar, .nav, .menu, .ad").forEach(e => e.remove());
  return body.textContent?.trim()?.slice(0, 3000) || "";
}

function extractCodeText(): string {
  const blocks = document.querySelectorAll("pre, code, .highlight, .blob-wrapper");
  return Array.from(blocks).map(el => el.textContent?.trim()?.slice(0, 1500)).filter(Boolean).join("\n\n").slice(0, 3000);
}

function extractVisibleText(): string {
  const body = document.body.cloneNode(true) as HTMLElement;
  body.querySelectorAll("nav, header, footer, aside, script, style, noscript, .sidebar, .nav, .menu, .ad").forEach(e => e.remove());
  return body.textContent?.replace(/\s+/g, " ").trim().slice(0, 3000) || "";
}

function extractPageSignals(): PageContext["pageSignals"] {
  const text = (els: Element[]) => els.map(e => e.textContent?.replace(/\s+/g, " ").trim() || "").filter(Boolean);
  return {
    headings: text(Array.from(document.querySelectorAll("h1, h2, h3"))).slice(0, 8),
    buttons: text(Array.from(document.querySelectorAll("button, [role='button'], input[type='submit'], input[type='button']"))).slice(0, 12),
    links: Array.from(document.querySelectorAll("a")).map(a => a.textContent?.replace(/\s+/g, " ").trim() || "").filter(Boolean).slice(0, 12),
    inputs: Array.from(document.querySelectorAll("input, textarea, select")).map(el => findLabel(el as HTMLElement)).filter(Boolean).slice(0, 12),
  };
}

function findLabel(element: HTMLElement): string {
  const aria = element.getAttribute("aria-label"); if (aria) return aria;
  if (element.id) { const lbl = [...document.querySelectorAll<HTMLLabelElement>("label[for]")].find(x=>x.htmlFor===element.id); if (lbl) return lbl.textContent?.trim() || ""; }
  const parent = element.closest(".form-group, .field, .question, .form-field, .input-group");
  if (parent) { const lblInParent = parent.querySelector("label, .label, .question-text"); if (lblInParent) return lblInParent.textContent?.trim() || ""; }
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.placeholder || element.name || element.id || "";
  }
  if (element instanceof HTMLSelectElement) {
    return element.name || element.id || "";
  }
  return element.id || "";
}

function findNearestQuestion(element: HTMLElement): string {
  let current: HTMLElement | null = element;
  for (let i = 0; i < 3 && current; i++) {
    const prev = current.previousElementSibling;
    if (prev && prev.textContent && prev.textContent.trim().length < 300) return prev.textContent.trim();
    current = current.parentElement;
  }
  return "";
}

function detectRatingScale(element: HTMLElement): number {
  const options = element.querySelectorAll('input[type="radio"], .star, [class*="star-"], li, button');
  return (options.length >= 2 && options.length <= 10) ? options.length : 5;
}

function isRatingWidget(el: HTMLElement): boolean {
  return !!(el.closest('[class*="rating"]') || el.closest('[class*="star"]') || el.closest('[role="radiogroup"]'));
}

function clickRating(container: HTMLElement, rating: number): boolean {
  if(!Number.isInteger(rating)||rating<1||rating>10)return false;
  const options = container.querySelectorAll('input[type="radio"], button[type="button"][aria-pressed]');
  const target=options[rating-1];
  if(!(target instanceof HTMLElement)||isIgnored(target)||LEGACY_ACTION_BLOCKED.test(findLabel(target)+" "+(target.textContent||"")))return false;
  target.click();
  return target instanceof HTMLInputElement ? target.checked : target.getAttribute("aria-pressed")==="true";
}

function isIgnored(el: HTMLElement): boolean {
  if(!visibleForGuide(el)||el.closest("[aria-disabled='true'],[aria-readonly='true']"))return true;
  if (el instanceof HTMLInputElement && (!["text","number","radio"].includes(el.type) || el.disabled || el.readOnly)) return true;
  if ((el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) && el.disabled) return true;
  if (el instanceof HTMLTextAreaElement && el.readOnly) return true;
  if (el instanceof HTMLButtonElement && (el.type!=="button"||el.disabled))return true;
  const desc=[findLabel(el),el.id,el.getAttribute("name"),el.getAttribute("placeholder"),el.getAttribute("autocomplete")].join(" ");
  return LEGACY_BLOCKED.test(desc)||/\b(?:cc-|one-time-code|current-password|new-password)\b/i.test(desc);
}

const legacyGuard=globalThis as typeof globalThis & {__hushLegacyInstalled?:boolean};
if(!legacyGuard.__hushLegacyInstalled){
legacyGuard.__hushLegacyInstalled=true;
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if(sender.id!==chrome.runtime.id || !message)return false;
  if (message.type === "HUSH_EXTRACT") {
    try { sendResponse({ ok: true, context: extractPageContext() }); }
    catch {sendResponse({ok:false,error:"Credential screen or restricted page. Continue manually."});}
    return false;
  }
  if (message.type === "HUSH_AUTOFILL") {
    const result=autoFillForm(message.suggestions);
    sendResponse({ok:result.filled>0 && result.errors.length===0,...result,error:result.errors.join(" ").slice(0,220)});
    return false;
  }
  return false;
});
}

// Action-first task handling is separate from legacy suggestions.
registerTaskHandlers();
registerGuideHandlers();
