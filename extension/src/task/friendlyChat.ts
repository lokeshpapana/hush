/** Deterministic conversation only for genuine greetings/help; no invented
 * knowledge and no model or browser action for these harmless replies. */
export function friendlyLocalReply(text:string):string|null{
  const clean=text.trim().replace(/[.!?]+$/,"").trim().toLowerCase();
  if(/^(?:hi|hello|hey|good morning|good afternoon|good evening)(?: hush)?$/.test(clean))
    return "Hi! What would you like me to do?";
  if(/^(?:help|what can you do|what can hush do|how can you help|what are your capabilities)$/.test(clean))
    return "I can help fill forms, summarize this page, find information, prepare a plan, or answer your questions. Tell me naturally what you need.";
  if(/^(?:thanks|thank you|thank you hush|thanks hush)$/.test(clean))return "You're welcome. What else can I help with?";
  if(/^(?:how are you|how are you doing)$/.test(clean))return "I'm here and ready to help. What are you working on?";
  return null;
}

/** A request for one missing ordinary field value. Do not reinterpret a
 * password, payment, or login command as a clarification. */
export function missingFieldLabel(text:string):string|null{
  const input=text.trim().replace(/^(?:(?:can|could|would) you|i need you to|i want you to)\s+/i,"").replace(/^please\s+/i,"");
  const m=/^(?:fill|set)\s+(?:the\s+)?([^\r\n]{1,120}?)\s*[.!?]?$/i.exec(input);
  if(!m||/\b(?:with|to|from|password|passcode|otp|captcha|code|card|bank|payment|login|sign in|profile|details|form|submit|send)\b/i.test(m[1]))return null;
  return m[1].trim();
}
