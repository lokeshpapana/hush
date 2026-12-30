// Ordinary profile data only; credentials, regulated/financial fields and IDs remain manual.
export const oneTimeCodeLabel = /(?:one[-_\p{Pd}\s]*time[-_\p{Pd}\s]*(?:code|password|passcode|pin)|\b(?:[th]otp|otp)\b|(?:\b(?:2fa|mfa|sms|authenticator|authentication|auth|temporary|login|sign[-_\p{Pd}\s]*in|two[-_\p{Pd}\s]*factor|multi[-_\p{Pd}\s]*factor)[-_\p{Pd}\s]*(?:code|pin)\b))/iu;
export const forbiddenProfileLabel = new RegExp(oneTimeCodeLabel.source + "|" + /(?:password|passcode|passphrase|\bpin\b|\botp\b|verification|security.?code|secret|token|api.?key|credit.?card|debit.?card|card.?number|cvv|cvc|bank|account.?number|aadhaar|aadhar|\bssn\b|social.?security|passport|national.?id|government.?id|(?:student|employee|tax|national|voter|identity|licen[cs]e|citizen|resident|registration).?(?:id|number)|\bpan\b|driver.?licen|date.?of.?birth|\bdob\b|birth.?date|salary|income|medical|health|diagnos|religion|ethnic|race|disability|username|user.?name|login|sign.?in|search|payment|checkout|billing.?code)/i.source, "iu");
export const forbiddenProfileValue = /(?:\bnvapi-[\w-]+|\bgsk_[\w-]+|\bhf_[\w-]{15,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:\d[ -]?){13,19}\b)/i;
const aliases:Record<string,string>={
 "name":"full name","full name":"full name","your name":"full name","contact name":"full name",
 "first name":"first name","given name":"first name","last name":"last name","surname":"last name","family name":"last name",
 "email":"email","email address":"email","e mail":"email","e mail address":"email","contact email":"email",
 "phone":"phone","phone number":"phone","mobile":"phone","mobile number":"phone","telephone":"phone","contact number":"phone",
 "address":"address","street address":"address","address line 1":"address","address 1":"address",
 "city":"city","town":"city","state":"state","province":"state","country":"country",
 "zip":"postal code","zip code":"postal code","postal code":"postal code","postcode":"postal code","pin code":"postal code",
 "organisation":"organization","company":"organization","company name":"organization","organization":"organization"
};
export const profileKey=(s:string)=>{
 const key=s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}\p{M}]+/gu," ").trim().replace(/\s+/g," ");
 return aliases[key]||key;
};
export type ProfileEntry={label:string;value:string};
export function allowedProfileLabel(label:string) {
 return !!profileKey(label)&&Array.from(label).length<=80&&!forbiddenProfileLabel.test(label)&&!/^(?:id|code|pin|age|birth|gender|sex)$/i.test(label.trim());
}
export function allowedProfileValue(value:string) {
 return !!value.trim()&&Array.from(value).length<=2000&&!forbiddenProfileValue.test(value);
}
export function validateEntries(entries:ProfileEntry[]):ProfileEntry[] {
 if(!Array.isArray(entries)||entries.length>50)throw Error("Keep at most 50 saved profile details.");
 const result:ProfileEntry[]=[];const keys=new Set<string>();
 for(const item of entries){
  if(!item||typeof item.label!=="string"||typeof item.value!=="string")throw Error("Invalid profile entry.");
  const label=item.label.trim(),value=item.value.trim();
  if(!label&&!value)continue;
  if(!allowedProfileLabel(label)||!allowedProfileValue(value))throw Error("Use ordinary details only; exclude passwords, codes, financial, identity and highly sensitive information.");
  const key=profileKey(label);if(keys.has(key))throw Error("Each saved profile label must be unique.");
  keys.add(key);result.push({label,value});
 }
 return result;
}
export function classifyProfileFields(fields:{id:string;label:string;profileAmbiguous?:boolean}[],entries:ProfileEntry[]){
 const count=new Map<string,number>();for(const f of fields){const key=profileKey(f.label);count.set(key,(count.get(key)||0)+1);}
 const values=new Map(validateEntries(entries).map(e=>[profileKey(e.label),e.value]));
 return fields.map(f=>{const key=profileKey(f.label),match=!f.profileAmbiguous&&count.get(key)===1?values.get(key):undefined;return {...f,value:match||"",known:match!==undefined,skip:false,save:false};});
}
