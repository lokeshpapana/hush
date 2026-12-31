import type { Field, Mutation, Receipt, Snapshot, Table, ExportReceipt } from "./types";
import {inspectTopbarPage} from "../panel/topbarPageProof";
declare const __HUSH_TOPBAR_DEV__:boolean;
import {allowedProfileLabel,allowedProfileValue,forbiddenProfileLabel,oneTimeCodeLabel,profileKey} from "../profile/policy";

type Editable = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
type Target = { element: Editable; field: Field; original: string; profile?:boolean; profileType?:string };
type TableData = { table: Table; cells: string[][]; element: HTMLTableElement; index: number };
type Session = { snapshot: Snapshot; href: string; targets: Map<string, Target>; tables: Map<string, TableData>; profile?:boolean };
type Undo = { id: string; href: string; changes: { target: Target; before: string; after: string }[] };
let session: Session | null = null;
let undo: Undo | null = null;
let mutating = false;
const newId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, "0")).join("");

const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
function takePoints(text: string, limit: number): string {
  // Iteration preserves complete Unicode code points without expanding the whole page.
  let out = "", count = 0;
  for (const point of text) { if (count++ >= limit) break; out += point; }
  return out;
}
const SENSITIVE = /(?:password|passcode|pin\b|otp\b|security.?code|verification.?code|secret|token|api.?key|credit.?card|debit.?card|cvv|cvc|bank|account.?number|aadhaar|ssn\b|social.?security|date.?of.?birth|dob\b|e.?mail|phone|mobile|address|postal|zip.?code|passport|username|user.?name|full.?name|first.?name|last.?name|legal.?name|salary|login|search)/i;
const SENSITIVE_AUTOCOMPLETE = /(?:name|email|tel|address|postal|cc-|username|password|one-time-code|bday|sex|transaction)/i;

function visible(el: Element): boolean {
  if (!(el instanceof HTMLElement) || !el.isConnected || el.closest("[hidden], [inert], [aria-hidden='true']")) return false;
  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
    const computed = getComputedStyle(p);
    if (computed.display === "none" || computed.visibility === "hidden" || computed.opacity === "0") return false;
  }
  return el.getClientRects().length > 0;
}

function labelOf(el: Editable): string {
  const aria = el.getAttribute("aria-label");
  const by = el.getAttribute("aria-labelledby")?.split(/\s+/).map(id => document.getElementById(id)?.textContent || "").join(" ");
  const labels = (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ? Array.from(el.labels || []).map(x => x.textContent || "").join(" ") : "";
  return normalize(aria || by || labels || el.getAttribute("placeholder") || el.getAttribute("name") || el.id || "").slice(0, 120);
}

function kindOf(el: Editable): Field["kind"] {
  if (el instanceof HTMLInputElement) return "text";
  if (el instanceof HTMLTextAreaElement) return "textarea";
  return "editable";
}

function eligible(el: Editable): boolean {
  if (!visible(el) || el.closest("[aria-disabled='true'], [aria-readonly='true']")) return false;
  if (el instanceof HTMLInputElement && (el.type !== "text" || el.disabled || el.readOnly)) return false;
  if (el instanceof HTMLTextAreaElement && (el.disabled || el.readOnly)) return false;
  if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement) && (!el.isContentEditable || el.getAttribute("role") !== "textbox" || el.parentElement?.isContentEditable)) return false;
  const label = labelOf(el);
  if (!label || /^(?:name|id|address|code|pin|age)$/i.test(label)) return false;
  const all = [label, el.id, el.getAttribute("name"), el.getAttribute("placeholder")].join(" ");
  return !SENSITIVE.test(all) && !oneTimeCodeLabel.test(all)
    && !SENSITIVE_AUTOCOMPLETE.test(el.getAttribute("autocomplete") || "");
}

function protectedDirectPage():boolean{
  return protectedProfilePage()||(typeof __HUSH_TOPBAR_DEV__!=="undefined"&&__HUSH_TOPBAR_DEV__&&!inspectTopbarPage(location.href).ok);
}
function protectedProfilePage():boolean {
  const href=location.href;
  if(!/^https?:\/\//i.test(href)||/(?:\/(?:login|signin|sign-in|checkout|payment|verify|oauth|auth)(?:[/?#]|$))/i.test(href))return true;
  return Array.from(document.querySelectorAll<Editable>("input,textarea")).some(el=>{
    if(!visible(el))return false;
    const autocomplete=el.getAttribute("autocomplete")||"";
    if(el instanceof HTMLInputElement && el.type==="password")return true;
    const l=[labelOf(el),el.id,el.getAttribute("name"),el.getAttribute("placeholder")].join(" ");
    return /(?:cc-|one-time-code|current-password|new-password)/i.test(autocomplete)|| oneTimeCodeLabel.test(l) || /(?:\botp\b|verification.?code|card.?number|\bcvv\b|\bcvc\b|password)/i.test(l);
  });
}
function profileEligible(el:Editable):boolean {
  if(!visible(el)||el.closest("[aria-disabled='true'], [aria-readonly='true']"))return false;
  if(el instanceof HTMLInputElement){if(!["text","email","tel"].includes(el.type)||el.disabled||el.readOnly)return false;}
  else if(el instanceof HTMLTextAreaElement){if(el.disabled||el.readOnly)return false;}
  else return false;
  const label=labelOf(el), all=[label,el.id,el.getAttribute("name"),el.getAttribute("placeholder")].join(" ");
  return allowedProfileLabel(label)&&!forbiddenProfileLabel.test(all)&&!/(?:cc-|username|password|one-time-code|bday|sex|transaction)/i.test(el.getAttribute("autocomplete")||"");
}
function valueOf(el: Editable): string {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : el.textContent || "";
}

function setValue(el: Editable, value: string): void {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    setter?.call(el, value);
  } else {
    el.textContent = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function boundedText(): string {
  const root = document.querySelector("article, main") || document.body;
  if (!root) return "";
  // Read visible text only and never read form control values or editable drafts.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  let total = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest("script, style, noscript, nav, footer, aside, form, input, textarea, select, [contenteditable], [hidden], [aria-hidden='true']") || !visible(parent)) continue;
    const chunk = normalize(node.textContent || "");
    if (!chunk) continue;
    const part = takePoints(chunk, 6000 - total);
    parts.push(part); total += Array.from(part).length + 1;
    if (total >= 6000) break;
  }
  return takePoints(parts.join("\n"), 6000);
}

function selectedText(): string {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode?.parentElement;
  const focus = selection?.focusNode?.parentElement;
  if (!selection || anchor?.closest("form, input, textarea, select, [contenteditable]") || focus?.closest("form, input, textarea, select, [contenteditable]")) return "";
  return takePoints(selection.toString().trim(), 6000);
}

function captureTable(el: HTMLTableElement, index: number): TableData {
  const rows = Array.from(el.rows).filter(r => visible(r));
  let truncated = rows.length > 500, budget = 100000;
  const cells: string[][] = [];
  for (const row of rows.slice(0, 500)) {
    const rawCells = Array.from(row.cells).filter(c => visible(c));
    if (rawCells.length > 40) truncated = true;
    const out: string[] = [];
    for (const cell of rawCells.slice(0, 40)) {
      const text = normalize(cell.innerText);
      if (text.length > 2000) truncated = true;
      const part = text.slice(0, Math.min(2000, budget));
      out.push(part); budget -= part.length;
      if (budget <= 0) { truncated = true; break; }
    }
    if (out.length) cells.push(out);
    if (budget <= 0) break;
  }
  const table: Table = {
    id: `table-${index + 1}`,
    label: normalize(el.caption?.textContent || el.getAttribute("aria-label") || `Table ${index + 1}`).slice(0, 120),
    rows: cells.length,
    columns: cells.reduce((n, row) => Math.max(n, row.length), 0),
    truncated,
  };
  return { table, cells, element: el, index };
}

export function scan(): Snapshot {
  if (mutating) throw new Error("An edit is in progress.");
  const targets = new Map<string, Target>();
  const tables = new Map<string, TableData>();
  const candidates = Array.from(document.querySelectorAll<Editable>('input[type="text"], input:not([type]), textarea, [contenteditable][role="textbox"]')).filter(eligible);
  for (const el of candidates.slice(0, 60)) {
    const field = { id: `field-${targets.size + 1}`, label: labelOf(el), kind: kindOf(el), blank: !valueOf(el).trim() };
    targets.set(field.id, { element: el, field, original: valueOf(el) });
  }
  const tableElements = Array.from(document.querySelectorAll("table")).filter(visible).slice(0, 20);
  for (const [i, el] of tableElements.entries()) {
    const data = captureTable(el, i);
    if (data.table.rows > 0) tables.set(data.table.id, data);
  }
  const snapshot: Snapshot = {
    id: newId(), title: document.title.slice(0, 150),
    fields: [...targets.values()].map(t => t.field), tables: [...tables.values()].map(t => t.table),
    pageText: boundedText(), selectedText: selectedText(),
  };
  session = { snapshot, targets, tables, href: location.href };
  return snapshot;
}

let profileDocumentId: string | null = null;
export function scanProfile(offset=0):{snapshot:Snapshot;origin:string;pageKey:string;nextOffset:number|null} {
  if(mutating||protectedProfilePage())throw Error("Profile fill is paused on login, verification, payment or restricted pages.");
  const targets=new Map<string,Target>();
  if(!Number.isSafeInteger(offset)||offset<0||offset>5000)throw Error("Invalid profile review batch.");
  const eligibleFields=Array.from(document.querySelectorAll<Editable>("input,textarea")).filter(profileEligible);
  // Alias counts must cover the entire document, not merely the visible review batch.
  const counts=new Map<string,number>();
  for(const el of eligibleFields){const key=profileKey(labelOf(el));counts.set(key,(counts.get(key)||0)+1);}
  const candidates=eligibleFields.slice(offset,offset+20);
  for(const el of candidates){
    const label=labelOf(el);
    // Field is structurally compatible with Snapshot; extra metadata is carried to the profile classifier.
    const field={id:"profile-"+(targets.size+1),label,kind:kindOf(el),blank:!valueOf(el).trim(),profileAmbiguous:(counts.get(profileKey(label))||0)>1};
    targets.set(field.id,{element:el,field,original:valueOf(el),profile:true,profileType:el instanceof HTMLInputElement?el.type:"textarea"});
  }
  const snapshot:Snapshot={id:newId(),title:takePoints(document.title,150),fields:[...targets.values()].map(t=>t.field),tables:[],pageText:"",selectedText:""};
  session={snapshot,targets,tables:new Map(),href:location.href,profile:true};
  return {snapshot,origin:new URL(location.href).origin,pageKey:(profileDocumentId??=newId())+":"+location.href,nextOffset:offset+20<eligibleFields.length?offset+20:null};
}
function fail(error: string): Receipt { return { ok: false, applied: 0, error }; }
// Used only inside the development guide, not exposed through page messages.
export const visibleForGuide = visible;
export function reviewedFieldElement(snapshotId: string, fieldId: string): HTMLElement | null {
  const active = session;
  const target = active?.targets.get(fieldId);
  if (!active || active.snapshot.id !== snapshotId || active.href !== location.href
      || !target || !targetStillValid(target) || target.original !== valueOf(target.element)) return null;
  return target.element;
}

function targetStillValid(t: Target): boolean {
  return (t.profile ? !protectedProfilePage()&&profileEligible(t.element)&&t.profileType===(t.element instanceof HTMLInputElement?t.element.type:"textarea") : eligible(t.element)) && t.field.kind === kindOf(t.element) && t.field.label === labelOf(t.element);
}

export async function apply(snapshotId: string, mutations: Mutation[], profile=false, direct=false): Promise<Receipt> {
  if (mutating) return fail("An edit is already in progress.");
  mutating = true;
  try { return await applyInternal(snapshotId, mutations, profile, direct); } finally { mutating = false; }
}

async function applyInternal(snapshotId: string, mutations: Mutation[], profile:boolean,direct:boolean): Promise<Receipt> {
  if(direct&&protectedDirectPage())return fail("Protected page. Nothing changed.");
  const active = session;
  if (!active || !!active.profile!==profile || snapshotId !== active.snapshot.id || location.href !== active.href) return fail("Page changed or wrong review mode. Review a new task before applying.");
  if (!Array.isArray(mutations) || mutations.length === 0 || mutations.length > 20) return fail("No valid edits.");
  const ids = new Set<string>();
  const changes: Undo["changes"] = [];
  for (const m of mutations) {
    if (!m || typeof m.fieldId !== "string" || typeof m.value !== "string" || !m.value.trim() || Array.from(m.value).length > 2000 || ids.has(m.fieldId)) return fail("Invalid or duplicate field edit.");
    if(profile&&!allowedProfileValue(m.value))return fail("This value is not eligible for profile fill.");
    const target = active.targets.get(m.fieldId);
    if (!target || !targetStillValid(target) || target.original !== valueOf(target.element)) return fail("A reviewed field disappeared or changed. Nothing applied.");
    if (target.element instanceof HTMLInputElement && /[\r\n]/.test(m.value)) return fail("Single-line field cannot contain a line break.");
    if (target.element instanceof HTMLInputElement || target.element instanceof HTMLTextAreaElement) {
      if (target.element.maxLength >= 0 && m.value.length > target.element.maxLength) return fail(`Value is too long for "${target.field.label}". Nothing applied.`);
    }
    changes.push({ target, before: target.original, after: m.value });
    ids.add(m.fieldId);
  }
  if (changes.every(c => c.before === c.after)) return fail("The requested values are already present. Nothing changed.");
  const attempted: Undo["changes"] = [];
  try {
    for (const change of changes) {
      if (change.before === change.after) continue;
      if (location.href !== active.href || (direct&&protectedDirectPage()) || !targetStillValid(change.target) || valueOf(change.target.element) !== change.before) throw new Error("Field changed during apply.");
      attempted.push(change); setValue(change.target.element, change.after);
    }
    await new Promise(resolve => setTimeout(resolve, 50));
    if (location.href !== active.href || attempted.some(c => !targetStillValid(c.target) || valueOf(c.target.element) !== c.after)) throw new Error("Site did not retain the edit.");
  } catch (error) {
    let rollbackFailed = false;
    for (const c of attempted.reverse()) {
      try {
        if (location.href !== active.href || !targetStillValid(c.target)) { rollbackFailed = true; continue; }
        const observed = valueOf(c.target.element);
        if (observed === c.before) continue;
        if (!targetStillValid(c.target) || observed !== c.after) { rollbackFailed = true; continue; }
        setValue(c.target.element, c.before);
        if (valueOf(c.target.element) !== c.before) rollbackFailed = true;
      } catch { rollbackFailed = true; }
    }
    await new Promise(resolve => setTimeout(resolve, 50));
    if (location.href !== active.href || attempted.some(c => !targetStillValid(c.target) || valueOf(c.target.element) !== c.before)) rollbackFailed = true;
    return { ...fail(rollbackFailed ? "Edit failed; some fields may have changed. Inspect the page." : "Edit failed; prior values restored."), rollbackFailed };
  }
  undo = { id: newId(), href: active.href, changes: attempted };
  session = null; // a reviewed plan is single-use
  return { ok: true, applied: attempted.length, undoId: undo.id };
}

export async function undoChanges(id: string): Promise<Receipt> {
  if (mutating) return fail("An edit is already in progress.");
  mutating = true;
  try { return await undoInternal(id); } finally { mutating = false; }
}

async function undoInternal(id: string): Promise<Receipt> {
  const previous = undo;
  if (!previous || previous.id !== id || previous.href !== location.href) return fail("No current undo for this page.");
  if (previous.changes.some(c => !targetStillValid(c.target) || valueOf(c.target.element) !== c.after)) return fail("Field changed since apply; won't overwrite your newer edits.");
  let restored = 0;
  try {
    for (const c of [...previous.changes].reverse()) {
      if (location.href !== previous.href || !targetStillValid(c.target) || valueOf(c.target.element) !== c.after) throw new Error("Field changed during undo.");
      setValue(c.target.element, c.before);
      if (valueOf(c.target.element) !== c.before) throw new Error("Site rejected restoration.");
      restored++;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
    if (location.href !== previous.href || previous.changes.some(c => !targetStillValid(c.target) || valueOf(c.target.element) !== c.before)) throw new Error("Site did not retain restoration.");
  } catch {
    undo = null;
    return { ok: false, applied: restored, error: "Undo incomplete; inspect the page before further edits." };
  }
  undo = null; session = null;
  return { ok: true, applied: restored };
}

function cellCsv(value: string): string {
  // Guard against spreadsheet formula execution when opening an exported CSV.
  const safe = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}
export function exportTable(snapshotId: string, tableId: string): ExportReceipt {
  if (!session || location.href !== session.href || snapshotId !== session.snapshot.id) return { ok: false, error: "Page changed. Scan again." };
  const data = session.tables.get(tableId);
  if (!data) return { ok: false, error: "No such reviewed table." };
  if (!visible(data.element)) return { ok: false, error: "Reviewed table disappeared. Scan again." };
  const current = captureTable(data.element, data.index);
  if (JSON.stringify(current.cells) !== JSON.stringify(data.cells) || JSON.stringify(current.table) !== JSON.stringify(data.table)) {
    return { ok: false, error: "Reviewed table changed. Scan it again before exporting." };
  }
  return { ok: true, text: data.cells.map(row => row.map(cellCsv).join(",")).join("\r\n") + "\r\n", rows: data.table.rows, truncated: data.table.truncated };
}

export function registerTaskHandlers(enableProfile=false) {
  const guard = globalThis as typeof globalThis & { __hushTaskListenerInstalled?: boolean };
  if (guard.__hushTaskListenerInstalled) return;
  guard.__hushTaskListenerInstalled = true;
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (message.type === "HUSH_TASK_SCAN") {
      try { sendResponse({ ok: true, snapshot: scan() }); } catch { sendResponse({ ok: false, error: "Cannot scan this page." }); }
      return false;
    }
    if (enableProfile && message.type === "HUSH_PROFILE_SCAN") {
      try { sendResponse({ok:true,...scanProfile(message.offset??0)}); } catch(e){sendResponse({ok:false,error:e instanceof Error?e.message:"Cannot review profile fields."});}
      return false;
    }
    if (enableProfile && message.type === "HUSH_PROFILE_APPLY") {apply(message.snapshotId,message.mutations,true).then(sendResponse).catch(()=>sendResponse(fail("Cannot apply profile.")));return true;}
    if (message.type === "HUSH_TASK_APPLY") { apply(message.snapshotId, message.mutations,false,message.direct===true).then(sendResponse).catch(() => sendResponse(fail("Cannot apply this task."))); return true; }
    if (message.type === "HUSH_TASK_UNDO") { undoChanges(message.undoId).then(sendResponse).catch(() => sendResponse(fail("Cannot undo this task."))); return true; }
    if (message.type === "HUSH_TASK_EXPORT") { sendResponse(exportTable(message.snapshotId, message.tableId)); return false; }
    return false;
  });
}
