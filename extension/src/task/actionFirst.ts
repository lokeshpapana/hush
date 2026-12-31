/** Deterministic action-first helpers. No model can select an action, field, or secret. */
export const MAX_TASK_QUESTIONS=2;
const PREFIX=/^(?:(?:can|could|would) you|i need you to|i want you to)\s+/i;
export function normalizeActionRequest(raw:string):string {
  const t=raw.trim().replace(PREFIX,"").replace(/^please\s+/i,"");
  // Preserve the literal value and only translate common action verbs.
  const put=/^(?:put|type|write|enter)\s+("[^"]+"|'[^']+')\s+(?:in|into)\s+(?:the\s+)?(.+?)$/is.exec(t);
  if(put)return "Fill "+put[2]+" with "+put[1];
  const assign=/^(?:change|update|enter|type)\s+(?:the\s+)?(.+?)\s+(?:to|with|as|=)\s+([\s\S]+)$/i.exec(t);
  if(assign)return "Fill "+assign[1]+" with "+assign[2];
  return t;
}
export function isNewOrProtectedCommand(raw:string):boolean {
  // A clarification is never a catch-all for unrelated, sensitive or new tasks.
  return /^(?:(?:please\s+)?(?:cancel|stop|undo|apply|save|copy|fill|set|change|update|enter|type|put|open|go to|visit|navigate|search|google|look up|research|investigate|compare|verify|click|scroll|point|guide|export|download|summari[sz]e|explain|draft|write|plan|help|send|submit|delete|pay|buy|purchase|transfer|authorize|approve|register|sign in|log in|install|run)\b|(?:can|could|would) you\b)/i.test(raw.trim()) ||
    /\b(?:password|passcode|otp|captcha|verification code|api[ _-]?key|credit card|bank account)\b/i.test(raw);
}
export function mayAsk(questions:number):boolean{return Number.isInteger(questions)&&questions>=0&&questions<MAX_TASK_QUESTIONS;}
export function shortReply(raw:string):string|null{
  const t=raw.trim().replace(/[.!?]+$/,"").toLowerCase();
  if(/^(?:hi|hello|hey|good morning|good afternoon|good evening)(?: hush)?$/.test(t))return "Ready.";
  if(/^(?:thanks|thank you)(?: hush)?$/.test(t))return "You're welcome.";
  if(/^(?:how are you|how are you doing)$/.test(t))return "Ready to work.";
  return null;
}
