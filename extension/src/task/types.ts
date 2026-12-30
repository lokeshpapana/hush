import type {GuideStep} from "../guide/steps";
export type FieldKind = "text" | "textarea" | "editable";
export type Field = { id: string; label: string; kind: FieldKind; blank: boolean };
export type Table = { id: string; label: string; rows: number; columns: number; truncated: boolean };
export type Snapshot = {
  id: string;
  title: string;
  fields: Field[];
  tables: Table[];
  pageText: string;
  selectedText: string;
};
export type Mutation = { fieldId: string; value: string };
export type Receipt = { ok: boolean; applied: number; error?: string; undoId?: string; rollbackFailed?: boolean };
export type ExportReceipt = { ok: boolean; text?: string; error?: string; rows?: number; truncated?: boolean };
export type ActionKind = "summary" | "explain" | "draft_reply" | "draft_text" | "answer" | "chat";
export type NavigationPlan = {kind:"navigation"; action:"open"|"search"; url:string; query?:string; followUp?:"summary"};
export type ResearchIntent = "research"|"search_summary"|"compare"|"investigate";
export type ResearchPlan = {kind:"research"; query:string; intent:ResearchIntent; objective:string};
export type ProfilePlan = {kind:"profile"; registration:boolean; objective:string};
export type FormQuestionsPlan = {kind:"form_questions"; objective:string; answers?:{label:string;value:string}[];source?:"selected"};
export type Plan =
  | { kind: "fill"; assignments: { label: string; value: string }[] }
  | { kind: "table"; choice?: number }
  | { kind: "page_text" }
  | NavigationPlan | ResearchPlan | ProfilePlan | FormQuestionsPlan
  | {kind:"app_open";app:"calculator"|"notepad"}
  | {kind:"guide"; steps:GuideStep[]}
  | { kind: "model"; mode: ActionKind; instruction: string; saveRequested?: boolean; scope?:"page"|"task"; purpose?:"planning"|"contextual_answer" }
  | { kind: "control"; name: "apply" | "undo" | "save" | "copy" }
  | { kind: "unknown"; reason: string };
