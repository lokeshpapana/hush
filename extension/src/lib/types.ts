// ═══════════════════════════════════════════════════════════
// HUSH — Type Definitions
// ═══════════════════════════════════════════════════════════

export interface FormField {
  type: "text" | "textarea" | "rating" | "select" | "checkbox";
  label: string;
  name: string;
  placeholder?: string;
  currentValue?: string;
  options?: string[];
  ratingScale?: number;
  required: boolean;
  id: string;
}

export interface Form {
  fields: FormField[];
  action?: string;
  formTitle?: string;
}

export interface ChatMessage {
  sender: string;
  text: string;
  timestamp?: string;
}

export interface PageContext {
  url: string;
  title: string;
  detectedType: "form" | "chat" | "article" | "code" | "unknown";
  timestamp: number;
  forms: Form[];
  chatMessages: ChatMessage[];
  selectedText: string | null;
  visibleText: string | null;
  pageSignals: {
    headings: string[];
    buttons: string[];
    links: string[];
    inputs: string[];
  };
  isLocal?: boolean;
}

export interface Suggestion {
  fieldLabel: string;
  fieldType: string;
  fieldId: string;
  suggestedValue: string | number;
  confidence: "high" | "medium" | "low";
}

export interface HushRequest {
  id: string;
  intent: "fill_form" | "reply_chat" | "summarize" | "explain" | "assist_page";
  context: PageContext;
  query?: string;
}

export interface HushResponse {
  id: string;
  suggestions: Suggestion[];
  timingMs: number;
  ok: boolean;
  error?: string;
}

export type HushStatus =
  | "idle"
  | "capturing"
  | "thinking"
  | "done"
  | "error"
  | "disconnected";
