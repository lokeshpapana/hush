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
export type Plan =
  | { kind: "fill"; assignments: { label: string; value: string }[] }
  | { kind: "table"; choice?: number }
  | { kind: "page_text" }
  | { kind: "model"; mode: ActionKind; instruction: string; saveRequested?: boolean }
  | { kind: "control"; name: "apply" | "undo" | "save" | "copy" }
  | { kind: "unknown"; reason: string };
