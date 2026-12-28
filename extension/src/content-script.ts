// ═══════════════════════════════════════════════════════════
// HUSH — Content Script (Stage 1: DOM Extraction)
// Injected into the active tab when user presses Ctrl+Shift+H.
// Reads the DOM. No pixels, no OCR, no vision model needed.
// ═══════════════════════════════════════════════════════════

import type { PageContext, FormField, Form, ChatMessage } from "./lib/types";
import { registerTaskHandlers } from "./task/dom";

export function extractPageContext(isLocal = false): PageContext {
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

  return ctx;
}

export function autoFillForm(suggestions: { fieldId: string; value: string | number }[]): { filled: number; errors: string[] } {
  let filled = 0;
  const errors: string[] = [];
  for (const s of suggestions) {
    try {
      const el = document.getElementById(s.fieldId) || document.querySelector(`[name="${s.fieldId}"]`);
      if (!el) { errors.push(`Field not found: ${s.fieldId}`); continue; }
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        el.value = String(s.value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        filled++;
      } else if (el instanceof HTMLSelectElement) {
        el.value = String(s.value);
        el.dispatchEvent(new Event("change", { bubbles: true }));
        filled++;
      } else if (isRatingWidget(el)) {
        clickRating(el, Number(s.value));
        filled++;
      }
    } catch (e) { errors.push(`Error filling ${s.fieldId}: ${e}`); }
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
    if (el instanceof HTMLSelectElement) {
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
  if (element.id) { const lbl = document.querySelector(`label[for="${element.id}"]`); if (lbl) return lbl.textContent?.trim() || ""; }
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

function clickRating(container: HTMLElement, rating: number): void {
  const options = container.querySelectorAll('input[type="radio"], .star, [class*="star-"], li, button');
  const target = options[rating - 1];
  if (target instanceof HTMLElement) target.click();
}

function isIgnored(el: HTMLElement): boolean {
  if (el instanceof HTMLInputElement && ["password", "hidden", "submit", "button"].includes(el.type)) return true;
  if (el.closest('[style*="display: none"], [hidden], [aria-hidden="true"]')) return true;
  return false;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "HUSH_EXTRACT") { sendResponse({ ok: true, context: extractPageContext() }); return true; }
  if (message.type === "HUSH_AUTOFILL") { sendResponse({ ok: true, ...autoFillForm(message.suggestions) }); return true; }
});

// Action-first task handling is separate from legacy suggestions.
registerTaskHandlers();
