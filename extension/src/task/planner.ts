import type { Field, Mutation, Plan, Snapshot, ResearchIntent } from "./types";
import {parseSteps} from "../guide/steps";
import {openPlan,searchPlan,validPublicQuery} from "./browserActions";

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

const PROFILE = /^(?:fill my (?:profile|details)|fill (?:saved )?details|use my (?:profile|details)|autofill (?:this|the) form|fill(?: (?:this|the))?(?: (?:form|page))? (?:from|with)(?: my)? (?:saved )?(?:profile|details))[.!]?$/i;
const PROTECTED_ACTION = /^(?:send(?!\s+(?:a\s+)?draft)|submit|buy|purchase|delete|pay|log\s*in|sign\s*in|authorize|approve|post|publish|transfer|install|run\s+(?:a\s+)?(?:shell|command|script))\b/i;
const PROTECTED_MANUAL = /\b(?:password|passcode|otp|captcha|verification code|api[ _-]?key|credit card|bank account|payment|purchase|submit|send|delete|approve|authorize|accept terms|sign in|log in)\b/i;
const EVIDENCE_SIGNAL = /\b(?:latest|current news|up[- ]to[- ]date|public web|web research|research papers?|with\s+(?:cited\s+)?(?:citations?|sources?|evidence|references?)|from\s+(?:primary|official|public)\s+sources?|cite\s+(?:sources?|papers?|studies)|verify\s+(?:every\s+)?(?:claim|claims|facts?|findings)|(?:source|evidence)[- ]backed|search\s+the\s+web)\b/i;
function unknown(reason:string):Plan{return {kind:"unknown",reason};}
function research(query:string,intent:ResearchIntent,objective:string):Plan {
  const clean=query.trim();
  if(!validPublicQuery(clean))return unknown("Enter one public research topic of at most 300 characters without private credentials. No sources retrieved.");
  return {kind:"research",query:clean,intent,objective};
}
function assignmentPlan(text:string):Extract<Plan,{kind:"fill"}>|null {
  const clauses = text.split(/(?:;|\n)\s*(?=(?:please\s+)?(?:fill|set)\s+)/i);
  const assignments = clauses.map(clause => {
    const m = clause.match(/^(?:please\s+)?(?:fill|set)\s+("[^"]+"|'[^']+'|[^"'].+?|[^"'])\s*(?:=|\bwith\b|\bto\b)\s*([\s\S]+)$/i);
    if (!m) return null;
    let value = m[2].trim();
    const quoted=(value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    if(quoted)value=value.slice(1,-1);
    // Avoid interpreting an apparent unquoted second action as a field value.
    if(!quoted&&/(?:;|\n)\s*(?:then\s+)?(?:submit|send|click|open|delete|pay|purchase|register|sign in|log in|scroll)\b/i.test(value))return null;
    return { label: m[1].trim(), value };
  });
  return assignments.every(a=>a!==null)?{kind:"fill",assignments:assignments as {label:string;value:string}[]}:null;
}
function extractExplicitAnswers(raw:string):{label:string;value:string}[]|null{
  // Only parse explicitly supplied label: answer pairs, not free-form prose.
  const lines=raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean), answers:{label:string;value:string}[]=[];
  if(!lines.length||lines.length>20)return null;
  for(const line of lines){
    const m=/^("[^"]+"|'[^']+'|[^:=]+?)\s*(?::|=)\s*(.+)$/.exec(line);
    if(!m)return null;
    answers.push({label:m[1].trim(),value:m[2].trim()});
  }
  return answers;
}
export function planTask(raw: string): Plan {
  const text = raw.trim().replace(/^(?:(?:can|could|would) you|i need you to|i want you to)\s+/i, "").replace(/^please\s+/i,"");
  if (!text) return unknown("Enter one task, or choose a quick action.");
  if (Array.from(text).length > 2000) return unknown("Keep requests under 2,000 characters.");
  const control = text.toLowerCase().replace(/[.!]$/, "");
  if (["apply", "undo", "save", "copy"].includes(control))return { kind: "control", name: control as "apply" | "undo" | "save" | "copy" };

  // Tier 1: exact user-data edits and saved profile take priority over all model keywords.
  if(PROFILE.test(text))return {kind:"profile",registration:false,objective:text};
  const explicitAnswer=/^answer\s+(?:the\s+)?(?:field\s+(.+?)|("[^"]+"|'[^']+'))\s+(?:with|to)\s+([\s\S]+)$/i.exec(text);
  const fill=assignmentPlan(explicitAnswer?"Fill "+(explicitAnswer[1]||explicitAnswer[2])+" with "+explicitAnswer[3]:text);
  if(fill)return fill;
  if(/^(?:fill|set)\b/i.test(text))return unknown("Supply exact field labels and values, one Fill/Set command per field. No changes made.");
  if(/^(?:register|sign\s+(?:me\s+)?up|enr(?:oll|ol)|join\s+(?:the\s+)?(?:workshop|course|event))\b/i.test(text)){
    if(PROTECTED_MANUAL.test(text))return unknown("Registration credentials, payment, agreement, CAPTCHA and submission need manual handling. Nothing was submitted.");
    return {kind:"profile",registration:true,objective:text};
  }
  if(/^(?:answer|complete|respond\s+to)\b.*\b(?:form\s+questions|questions\s+(?:in|on)\s+(?:this|the)\s+form|questions\s+on\s+this\s+page|fields\s+(?:in|on)\s+(?:this|the)\s+form|(?:this|the)\s+form)\b/is.test(text)){
    const exact=/\b(?:using|with)\s+(?:these\s+)?exact\s+answers\s*:\s*([\s\S]+)$/i.exec(text);
    if(exact){
      const answers=extractExplicitAnswers(exact[1]);
      if(!answers)return unknown("Provide one exact field label: answer per line. No answers guessed.");
      return {kind:"form_questions",objective:text,answers};
    }
    if(/\b(?:using|with|from)\s+(?:my\s+)?(?:saved\s+)?(?:profile|details)\b/i.test(text))return {kind:"profile",registration:false,objective:text};
    if(/\b(?:using|with|from|based\s+on)\s+(?:the\s+)?selected\s+(?:text|facts|content)\b/i.test(text))return {kind:"form_questions",objective:text,source:"selected"};
    const facts=/\b(?:using|with|based\s+on)\s+(?:these\s+)?facts\s*:\s*([\s\S]+)$/i.exec(text);
    if(facts){const answers=extractExplicitAnswers(facts[1]);if(answers)return {kind:"form_questions",objective:text,answers};}
    return {kind:"form_questions",objective:text};
  }
  if(PROTECTED_ACTION.test(text))return unknown("Hush does not submit, send, pay, sign in, delete, run shell commands or authorize actions. Complete those manually.");

  // Tier 2: exact navigation or search is never an implicit current-page summary.
  const native=/^open\s+(calculator|notepad)[.!]?$/i.exec(text);
  if(native)return {kind:"app_open",app:native[1].toLowerCase() as "calculator"|"notepad"};
  const opener=/^(?:open|go\s+to|navigate\s+to|visit)\s+(.+)$/is.exec(text);
  if(opener){
    const target=opener[1].replace(/^(?:this\s+website|the\s+website|website|this\s+url)\s+/i,"").trim();
    const summary=/^(.+?)\s+(?:and|then)\s+(?:summari[sz]e(?:\s+it|\s+the\s+page)?|give\s+me\s+a\s+summary)[.!]?$/i.exec(target);
    return openPlan(summary?summary[1]:target,summary?"summary":undefined)||unknown("Use an ordinary HTTP(S) URL or a supported web app name. Protected URLs and arbitrary desktop apps are not opened.");
  }
  const search=/^(?:search(?:\s+(?:the\s+)?(?:web|internet))?\s+for|search\s+online\s+for|google|look\s+up)\s+(.+)$/is.exec(text);
  if(search){
    const tail=search[1].trim();
    const follow=/^(.+?)(?:[;,]\s*|\s+(?:and\s+then|and|then)\s+)(?:give\s+(?:me\s+)?a\s+summary|summari[sz]e|compare|investigate|verify|write\s+(?:a\s+)?report|explain\s+(?:the\s+findings|it)|tell\s+me\s+(?:about|whether|what)|answer)\b[\s\S]*$/i.exec(tail);
    if(/\b(?:on|in)\s+(?:this|the)\s+(?:page|tab)\s*$/i.test(follow?follow[1]:tail))return unknown("Web search is separate from current-page tasks. For this page, point to an exact heading or ask about its visible text.");
    if(follow){const requested=tail.slice(follow[1].length);return research(follow[1],/\bcompare\b/i.test(requested)?"compare":/\b(?:investigate|verify)\b/i.test(requested)?"investigate":"search_summary",text);}
    return searchPlan(tail)||unknown("Enter a public web-search query under 300 characters without passwords or secrets. No search opened.");
  }
  // Explicit genuine research signals must not fall through to a generic model draft.
  if(/^(?:research|investigate|compare|fact[- ]?check|verify)\b/i.test(text)||/^(?:write|prepare|create|draft)\b.*\bresearch\s+report\b/i.test(text)){
    if(/(?:;|\n)\s*(?:research|compare|plan|investigate)\s+(?!(?:the\s+)?(?:sources?|results?|findings?|evidence)\b)/i.test(text))
      return unknown("Choose one research objective per request. No sources retrieved or experiments executed.");
    const intent:ResearchIntent=/^compare\b/i.test(text)?"compare":/^(?:investigate|fact[- ]?check|verify)\b/i.test(text)?"investigate":"research";
    const query=text.replace(/^(?:research|investigate|compare|fact[- ]?check|verify)\s+/i,"")
      .replace(/^(?:write|prepare|create|draft)\s+(?:a\s+)?(?:detailed\s+)?research\s+report\s+(?:about|on|regarding)\s+/i,"")
      .replace(/\s+(?:with\s+(?:citations?|sources?|references?)|and\s+verify\s+every\s+claim)[.!]?$/i,"").trim();
    if(/^(?:(?:\d+|one|two|three|four|five|several|many)\s+)?sources?[.!]?$/i.test(query))
      return unknown("Name the actual research topic. No source has been retrieved.");
    return research(query,intent,text);
  }
  if(/^analy[sz]e\b/i.test(text)){
    if(/\b(?:these findings|this dataset|this file|my experiment)\b/i.test(text)&&!EVIDENCE_SIGNAL.test(text))return unknown("Provide the actual findings or dataset and a permitted analysis scope. Hush has not run or validated an experiment.");
    if(EVIDENCE_SIGNAL.test(text))return research(text,"investigate",text);
    return {...modelPlan("answer",text) as Extract<Plan,{kind:"model"}>,scope:"task",purpose:"planning"};
  }
  if(/^(?:plan|design|organize|prepare\s+(?:a\s+)?plan|make\s+(?:a\s+)?plan)\b/i.test(text)){
    if(EVIDENCE_SIGNAL.test(text))return research(text,"research",text);
    return {...modelPlan("draft_text",text) as Extract<Plan,{kind:"model"}>,scope:"task",purpose:"planning"};
  }
  // Explicit guide steps use the existing page-scoped reviewed cursor/action implementation.
  if(/^(?:guide(?:\s+me)?\s*:\s*|scroll\b|point\s+to\b|click\b)/i.test(text)){
    const guideText=text.replace(/^guide(?:\s+me)?\s*:\s*/i,"");
    const parsed=parseSteps(guideText);
    if(parsed.error||!parsed.steps.length)return unknown(parsed.error||"Supply exact reviewed guide steps.");
    if(parsed.steps.some(step=>step.kind!=="scroll"&&(PROTECTED_MANUAL.test(step.label)||/^(?:the\s+)?(?:button|link|control|item|field)$/i.test(step.label))))return unknown("Use an exact ordinary heading, allowed tab or disclosure label. Sensitive or ambiguous actions need manual handling.");
    return {kind:"guide",steps:parsed.steps};
  }
  if (/^(?:extract|export|save|download)\b.*\btable\b/i.test(text)) {
    const selection = text.match(/\btable\s+(\d+)\b/i);
    return { kind: "table", choice: selection ? Number(selection[1]) : undefined };
  }
  if (/^(?:extract|save|download|export)\s+(?:the\s+)?(?:page|article|selected|visible)\s+(?:text|content)\b/i.test(text)) return { kind: "page_text" };
  const pageScope=/\b(?:this\s+(?:page|article|tab|document|text)|current\s+(?:page|tab|article)|selected\s+(?:text|content)|visible\s+(?:text|content)|on\s+(?:this|the)\s+page|from\s+(?:this|the)\s+page|above\s+text)\b/i.test(text);
  if (/^(?:summari[sz]e|give\s+(?:me\s+)?a\s+summary\s+of)\b/i.test(text)) {
    if(EVIDENCE_SIGNAL.test(text)&&!pageScope)return research(text,"search_summary",text);
    // A named policy/page summary is a current reviewed source request, not a web search.
    if(pageScope||/^summari[sz]e\s+the\s+/i.test(text))return modelPlan("summary",text);
    return unknown("Do you mean the current page or a public web search? Say 'Summarize this page' or 'Search the web for … and summarize'.");
  }
  if (/^explain\b/i.test(text)) {
    if(EVIDENCE_SIGNAL.test(text)&&!pageScope)return research(text,"research",text);
    if(pageScope)return modelPlan("explain",text);
    return {...modelPlan("answer",text) as Extract<Plan,{kind:"model"}>,scope:"task"};
  }
  if (/^(?:draft|compose|write|prepare)\b.*\b(?:reply|response|message)\b/i.test(text)) return modelPlan("draft_reply", text);
  if (/^(?:draft|compose|write|prepare)\b/i.test(text)) return modelPlan("draft_text", text);
  if (/^(?:what|where|when|why|who|how|which|can you explain|answer)\b/i.test(text)) {
    if(EVIDENCE_SIGNAL.test(text)&&!pageScope)return research(text,"research",text);
    if(pageScope||/\b(?:the\s+(?:return|refund|delivery|shipping|privacy|cancellation)\s+policy)\b/i.test(text))
      return {...modelPlan("answer",text) as Extract<Plan,{kind:"model"}>,purpose:"contextual_answer"};
    return {...modelPlan("answer",text) as Extract<Plan,{kind:"model"}>,scope:"task"};
  }
  if (/^(?:chat about|tell me about|let[’']s talk about|give me advice (?:on|about)|help me understand)\b/i.test(text)&&!PROTECTED_MANUAL.test(text)) return {kind:"model",mode:"chat",instruction:text,scope:"task"};
  return unknown('Try "Fill Feedback with Great workshop", "Open https://example.com", "Search the web for …", or "Summarize this page".');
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
