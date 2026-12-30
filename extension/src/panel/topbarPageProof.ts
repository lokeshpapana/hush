// Serializable top-frame function. It inspects bounded control metadata only:
// no form value, selected value, page text, screenshot, cookies, storage or network access.
// The only output is an eligibility boolean and a fixed reason code.
export function inspectTopbarPage(expectedUrl:string):{ok:boolean;reason?:"changed"|"protected"|"unverified"} {
  try{
    if(window.top!==window||location.href!==expectedUrl||document.visibilityState!=="visible")return {ok:false,reason:"changed"};
    const consumed=new Set<Element>();let count=0,roots=0,controls=0;
    const controlSelector="input,textarea,select,[contenteditable]:not([contenteditable='false']),[role='textbox'],[role='spinbutton'],iframe,frame";
    const protectedPattern=/\b(?:password|passphrase|passcode|otp|totp|hotp|one\s*time(?:\s+(?:code|password|passcode|pin))?|verification\s+(?:code|pin)|(?:2fa|mfa|sms|auth|authentication)\s*(?:code|pin)?|security\s+(?:code|pin)|cvv2?|cvc2?|csc|card\s*(?:number|no|expiry|expiration|code|security)|credit\s+card|debit\s+card|cardholder|cc\s*(?:number|exp|csc|cvv|name)|exp(?:iry|iration)?\s+(?:month|year)|bank\s+account(?:\s+(?:number|no))?|routing\s+number|iban|swift\s+code|upi\s+pin|payment\s+(?:pin|password|code)|pin\s*(?:code|number)?)\b/i;
    const normalize=(s:string)=>s.normalize("NFKC").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_\p{Dash_Punctuation}\u2212.]+/gu," ").replace(/\s+/g," ");
    const potentiallyRendered=(el:Element)=>{
      let node:Element|null=el;let hops=0;
      while(node&&hops++<100){
        const style=getComputedStyle(node);
        if(style.display==="none"||style.opacity==="0"||style.contentVisibility==="hidden")return false;
        node=node.parentElement||((node.getRootNode() as ShadowRoot).host||null);
      }
      if(node)throw Error("Unverified ancestor depth");
      return true;
    };
    const visible=(el:Element)=>{
      if(!el.isConnected||el.tagName.toLowerCase()==="input"&&el.getAttribute("type")?.toLowerCase()==="hidden")return false;
      if(!Array.from(el.getClientRects()).some(r=>r.width>0&&r.height>0))return false;
      const style=getComputedStyle(el);
      // Visibility can be overridden by descendants; use the control's computed value,
      // not a hidden ancestor's visibility (a visibly rendered password must still veto).
      if(style.visibility==="hidden"||style.visibility==="collapse")return false;
      const check=(el as Element&{checkVisibility?:(o:object)=>boolean}).checkVisibility;
      if(typeof check==="function"&&!check.call(el,{checkOpacity:true,opacityProperty:true,checkVisibilityCSS:true,visibilityProperty:true,contentVisibilityAuto:true}))return false;
      return potentiallyRendered(el);
    };
    const labelText=(label:Element):string=>{
      // Read label text nodes only, skipping every descendant form/editable control
      // (including textarea default text). Never inspect .value or value attributes.
      let text="",seen=0;
      const walk=document.createTreeWalker(label,NodeFilter.SHOW_TEXT);
      let n:Node|null;
      while((n=walk.nextNode())&&seen++<40&&text.length<180){
        const parent=n.parentElement;
        if(!parent||parent.closest("input,textarea,select,option,[contenteditable],[role='textbox'],[role='spinbutton']"))continue;
        text+=" "+(n.nodeValue||"").slice(0,180-text.length);
      }
      return text;
    };
    const protectedControl=(el:Element)=>{
      if(!visible(el))return false;
      const tag=el.tagName.toLowerCase();
      if(tag==="iframe"||tag==="frame")throw Error("Visible embedded frame");
      if(tag==="input"&&el.getAttribute("type")?.toLowerCase()==="password")return true;
      const auto=(el.getAttribute("autocomplete")||"").toLowerCase();
      if(auto.split(/\s+/).some(t=>t==="one-time-code"||t==="current-password"||t==="new-password"||t.startsWith("cc-")))return true;
      const meta=["id","name","placeholder","aria-label","title","autocomplete"].map(a=>(el.getAttribute(a)||"").slice(0,180));
      const labels=(el as HTMLInputElement).labels;
      if(labels)for(const label of Array.from(labels).slice(0,4))meta.push(labelText(label));
      const ids=(el.getAttribute("aria-labelledby")||"").split(/\s+/).slice(0,4);
      for(const id of ids){if(id){const label=el.getRootNode() instanceof Document?document.getElementById(id):(el.getRootNode() as ShadowRoot).getElementById(id);if(label)meta.push(labelText(label));}}
      return protectedPattern.test(normalize(meta.join(" ")));
    };
    const scan=(root:Document|ShadowRoot):boolean=>{
      if(++roots>32)throw Error("Too many shadow roots");
      const nodes=root.querySelectorAll("*");
      if(count+nodes.length>8000)throw Error("Unverified large document");
      count+=nodes.length;
      for(const el of Array.from(root.querySelectorAll(controlSelector))){
        if(consumed.has(el))continue;consumed.add(el);
        if(++controls>512)throw Error("Too many controls");
        if(protectedControl(el))return false;
      }
      for(const el of Array.from(nodes)){
        // Open shadow controls are inspected. A visibly rendered defined custom
        // element with opaque internals is not silently treated as safe.
        if(el.shadowRoot){if(!scan(el.shadowRoot))return false;}
        else if(el.tagName.includes("-")&&el.matches(":defined")&&potentiallyRendered(el)&&(visible(el)||getComputedStyle(el).display==="contents"))throw Error("Opaque custom control");
      }
      return true;
    };
    return scan(document)?{ok:true}:{ok:false,reason:"protected"};
  }catch{return {ok:false,reason:"unverified"};}
}
