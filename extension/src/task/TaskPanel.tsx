import {guardPanelTab,scopedSendMessage,scopedExecuteScript,capturePanelVersion,guardPanelVersion,queryAuthorizedActiveTab} from "../panel/target";
import { useEffect, useRef, useState, type MutableRefObject, type FormEvent, type ReactNode } from "react";
import { planTask, resolveAssignments, matchField } from "./planner";
import {openReviewedTab,searchPlan,type NavigationScope,type NavigationReceipt} from "./browserActions";
import {selectedFactAnswers} from "./formFacts";
import {describeStep,validateStep,type GuideStep,type GuidePreview,type GuideResult} from "../guide/steps";
import { GuidePanel } from "../guide/GuidePanel";
import { inspectEngine, generateText, providerLabel, resolveProviderRoutes, type EngineDescriptor, type ResultMethod } from "./model";
import type { ActionKind, ExportReceipt, Mutation, Receipt, Snapshot, NavigationPlan, ResearchPlan, ProfilePlan, Field } from "./types";
import "./task.css";
import { SpeakControl } from "./SpeakControl";
import { VoiceControl } from "./VoiceControl";
import { SilentChat } from "./SilentChat";
import {runResearch,formatResearchEvidence,type ResearchApproval,type ResearchReceipt} from "./research";
import {ResearchReview,ResearchResult} from "./ResearchReview";
import {openNativeApp,nativeAppLabels,type AppApproval} from "./nativeApps";
import {AppLaunchReview} from "./AppLaunchReview";
import {pageExcerpt,quickPageSummary,formatPageExcerpt,type PageExcerpt} from "./groundedAnswer";
import {PageExcerptReview} from "./PageExcerptReview";
import {friendlyReviewEdition,managedPair} from "./managedConnection";
import {friendlyLocalReply,missingFieldLabel} from "./friendlyChat";
import {textOnlyEdition,designReviewEdition} from "./textEdition";
import {needsDesignOutput} from "./designOutput";
import {normalizeActionRequest,isNewOrProtectedCommand,mayAsk,shortReply} from "./actionFirst";

// Firefox exposes its promise-based API as browser; Chromium uses chrome.
const actionsApi = (globalThis as typeof globalThis & { browser?: typeof chrome }).browser ?? chrome;

type BoundPage = { tabId: number; snapshot: Snapshot };
type Generation = { mode: ActionKind; instruction: string; saveRequested?: boolean; scope?:"page"|"task"; purpose?:"planning"|"contextual_answer" };
type ReadyGuide=Extract<GuidePreview,{ok:true}>;
type GuideReview = {kind:"guide";tabId:number;steps:GuideStep[];next:number;preview:ReadyGuide;panelVersion:number;completed:string[]};
export type TaskStatus="idle"|"working"|"review"|"ready"|"needs_attention";
type Pending =
  | { kind: "fill"; page: BoundPage; mutations: Mutation[]; manualHandoff?:{answered:number;skipped:number} }
  | {kind:"clarify_field";page:BoundPage;field:Field;questions?:number}
  | {kind:"clarify_label";page:BoundPage;value?:string;questions:number}
  | { kind: "tables"; page: BoundPage }
  | {kind:"voice_export";page:BoundPage;mode:"table"|"page_text";tableId?:string;source?:string}
  | {kind:"navigation";plan:NavigationPlan;scope:NavigationScope}
  | {kind:"research";request:ResearchPlan;scope:NavigationScope}
  | {kind:"research_result";receipt:ResearchReceipt;scope:NavigationScope}
  | {kind:"page_excerpt";result:PageExcerpt;page:BoundPage;source:string;saveRequested?:boolean}
  | {kind:"app_open";app:"calculator"|"notepad";scope:NavigationScope}
  | {kind:"profile";page:BoundPage;request:ProfilePlan}
  | {kind:"form_questions";page:BoundPage;fields:Field[]}
  | GuideReview
  | { kind: "provider"; page: BoundPage; engine: EngineDescriptor; request: Generation; source: string }
  | { kind: "generated"; page: BoundPage; text: string; mode: ActionKind; model: string; method: ResultMethod; timingMs: number; engine: EngineDescriptor; scope?:"page"|"task"; purpose?:"planning"|"contextual_answer" };
export type UndoRef = { tabId: number; undoId: string };
type QueuedVoice = {id:number;request:string;tabId:number;windowId:number;url:string|null};
type Entry = { who: "You" | "Hush"; text: string };

async function activeTabInfo():Promise<{tabId:number;windowId:number;url:string|null}> {
  // Trusted controls query the exact bound target; older popup editions use their current window.
  const tab=await queryAuthorizedActiveTab(actionsApi);
  guardPanelTab(tab);
  if(typeof tab?.id!=="number")throw Error("No active browser tab.");
  return {tabId:tab.id,windowId:typeof tab.windowId==="number"?tab.windowId:-1,url:typeof tab.url==="string"?tab.url:null};
}
async function activeTab(): Promise<number> {return (await activeTabInfo()).tabId;}

async function scanPage(assertLive:()=>void): Promise<BoundPage> {
  assertLive();const tabId = await activeTab();assertLive();
  let reply: { ok: boolean; snapshot?: Snapshot; error?: string } | undefined;
  try { reply = await scopedSendMessage(actionsApi, tabId, { type: "HUSH_TASK_SCAN" }); } catch { /* inject once */ }
  assertLive();
  if (!reply?.ok) {
    try {
      await scopedExecuteScript(actionsApi,tabId,["src/content-script.js"]);
      assertLive();reply = await scopedSendMessage(actionsApi, tabId, { type: "HUSH_TASK_SCAN" });
    } catch { throw new Error("Hush cannot read this browser page. Open a regular webpage and retry."); }
  }
  assertLive();
  if (!reply?.ok || !reply.snapshot) throw new Error(reply?.error || "Could not scan the active page.");
  if (await activeTab() !== tabId) throw new Error("Active tab changed during scan. Retry.");
  assertLive();return { tabId, snapshot: reply.snapshot };
}

function safeName(title: string, suffix: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 54);
  return `hush-${slug || "page"}-${suffix}`;
}

function download(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link);
  link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function TaskPanel({ commandAddon, responseAddon, friendly = false, undoBridge, onBusyChange, compactBar, onProfileFill,onTaskStatus }: { commandAddon?: (setText: (text: string) => void, disabled: boolean) => ReactNode; responseAddon?: (text: string, disabled: boolean) => ReactNode; friendly?: boolean; undoBridge?: MutableRefObject<UndoRef | null>; onBusyChange?: (busy: boolean) => void; compactBar?: (setText: (text:string)=>void, disabled:boolean, expanded:boolean, toggle:()=>void,enqueue:(text:string)=>void,clearQueue:()=>void)=>ReactNode; onProfileFill?:()=>void;onTaskStatus?:(status:TaskStatus)=>void } = {}) {
  const [command, setCommand] = useState("");
  const [expanded,setExpanded]=useState(friendlyReviewEdition||textOnlyEdition);
  const compact=!!compactBar;
  const design=compact&&designReviewEdition;
  const [showHistory,setShowHistory]=useState(false);
  const [busy, setBusy] = useState(false);
  const operationLock=useRef(false);
  const mounted=useRef(true);
  const runScope=useRef<{controller:AbortController;panelVersion:number}|null>(null);
  function assertRunLive(){
    const scope=runScope.current;
    if(!mounted.current||!scope||scope.controller.signal.aborted)throw Error("Task cancelled because its panel ended.");
    guardPanelVersion(scope.panelVersion);
  }
  function runIsLive(){try{assertRunLive();return true;}catch{return false;}}
  const [voiceQueue,setVoiceQueue]=useState<QueuedVoice[]>([]);
  const [queueInfo,setQueueInfo]=useState("");
  const queueEpoch=useRef(0),queueSequence=useRef(0);
  const queueChain=useRef<Promise<void>>(Promise.resolve());
  const queueCount=useRef(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const guideTab=useRef<{tabId:number;panelVersion:number}|null>(null);
  const [formAnswers,setFormAnswers]=useState<Record<string,string>>({});
  const [lastNavigation,setLastNavigation]=useState<NavigationReceipt|null>(null);
  const [target, setTarget] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [tableId, setTableId] = useState("");
  const [lastUndo, setUndoState] = useState<UndoRef | null>(() => undoBridge?.current ?? null);
  function setLastUndo(value: UndoRef | null) { if (undoBridge) undoBridge.current = value; setUndoState(value); }
  const [activeRequest,setActiveRequest]=useState("");
  const [heardCommand,setHeardCommand]=useState("");
  const [notice, setNotice] = useState(compact ? "" : "Tell Hush what to do on this page.");
  const [error, setError] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [lastExport, setLastExport] = useState<{ name: string; detail: string } | null>(null);

  function log(who: Entry["who"], text: string) {
    setEntries(old => [...old.slice(-5), { who, text: text.slice(0, 300) }]);
  }
  function report(text: string, failed = false) {
    setNotice(text); setError(failed); log("Hush", text);
  }
  function cancelGuide(){
    const ref=guideTab.current;guideTab.current=null;
    if(ref)try{guardPanelVersion(ref.panelVersion);void scopedSendMessage(actionsApi,ref.tabId,{type:"HUSH_GUIDE_CANCEL"}).catch(()=>{});}catch{/* activation expired */}
  }
  function resetTask() { cancelGuide();setPending(null); setTarget(""); setTableId("");setFormAnswers({}); }
  useEffect(()=>{if((textOnlyEdition||designReviewEdition)&&pending?.kind==="fill"&&pending.mutations.length){const page=pending.page;const id=pending.mutations[0].fieldId;const version=capturePanelVersion();try{guardPanelVersion(version);void scopedSendMessage(actionsApi,page.tabId,{type:"HUSH_TASK_POINT",snapshotId:page.snapshot.id,fieldId:id}).catch(()=>{});}catch{}return()=>{try{guardPanelVersion(version);void scopedSendMessage(actionsApi,page.tabId,{type:"HUSH_TASK_CURSOR_CLEAR"}).catch(()=>{});}catch{}};}},[pending]);
  useEffect(()=>{onTaskStatus?.(busy?"working":error?"needs_attention":(pending?.kind==="research_result"||pending?.kind==="page_excerpt")?"ready":pending?"review":notice?"ready":"idle");},[busy,error,pending,notice,onTaskStatus]);
  function clearVoiceQueue(){
    queueEpoch.current++;queueCount.current=0;setVoiceQueue([]);setQueueInfo("");
  }
  function enqueueVoice(raw:string){
    const request=raw.trim();
    if(!request||Array.from(request).length>2000)return;
    const plan=planTask(request);
    if(plan.kind==="control"){
      setQueueInfo("Use the visible review controls to approve, undo or save. Voice cannot confirm a pending action.");
      return;
    }
    if(queueCount.current>=6){setQueueInfo("Queue full. Finish or clear waiting tasks.");return;}
    queueCount.current++;
    const epoch=queueEpoch.current, id=++queueSequence.current;
    queueChain.current=queueChain.current.then(async()=>{
      try{
        const page=await activeTabInfo();
        if(epoch!==queueEpoch.current)return;
        setVoiceQueue(old=>[...old,{id,request,...page}]);setQueueInfo("");
      }catch{if(epoch===queueEpoch.current){queueCount.current--;setQueueInfo("No browser page attached. Try again.");}}
    });
  }
  // Start the next command once the previous one has a confirmed completion or has been dismissed.
  // A pending review blocks dispatch; the microphone and queue can remain active.
  useEffect(()=>{
    if(!compact||busy||pending||operationLock.current||!voiceQueue.length)return;
    const next=voiceQueue[0];queueCount.current=Math.max(0,queueCount.current-1);
    setVoiceQueue(old=>old.filter(v=>v.id!==next.id));
    run(next.request,next);
    // run synchronously takes the operation lock before its first await.
  },[compact,busy,pending,voiceQueue]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;runScope.current?.controller.abort();queueEpoch.current++;queueCount.current=0;cancelGuide();};},[]);

  async function ensureTab(tabId: number) {
    assertRunLive();
    if (await activeTab() !== tabId) throw new Error("The reviewed tab is no longer active. Return to it and retry.");
    assertRunLive();
  }

  async function captureNavigation():Promise<NavigationScope>{
    assertRunLive();const origin=await activeTabInfo();assertRunLive();
    if(origin.windowId<0)throw Error("Browser window is not available. Reopen Hush on the target page.");
    return {...origin,panelVersion:capturePanelVersion()};
  }
  async function assertNavigationScope(scope:NavigationScope){
    assertRunLive();guardPanelVersion(scope.panelVersion);
    const now=await activeTabInfo();assertRunLive();
    if(now.tabId!==scope.tabId||now.windowId!==scope.windowId||(scope.url!==null&&now.url!==scope.url)){
      clearVoiceQueue();resetTask();throw Error("The reviewed page or browser window changed. Review again; already approved requests may have been sent.");
    }
  }
  async function performNavigation(plan:NavigationPlan,scope:NavigationScope){
    const receipt=await openReviewedTab(actionsApi,plan,scope,()=>assertNavigationScope(scope));assertRunLive();
    setLastNavigation(receipt);resetTask();
    report(receipt.action==="search"
      ? `Opened a new search-results tab (#${receipt.tabId}). Results have not been read or summarized. Select that tab and activate Hush again to review sources.`
      : `Opened a new browser tab (#${receipt.tabId}). Page load is not verified. Select that tab and activate Hush again${plan.followUp?" before requesting the summary":""}.`);
  }
  async function approveResearch(approval:ResearchApproval){
    if(!pending||pending.kind!=="research")throw Error("No research approval pending.");
    const reviewed=pending.scope;
    await assertNavigationScope(reviewed);
    // Consume approval before network; a timeout may follow an already-sent public query.
    resetTask();setNotice("Retrieving the selected public source records; no page text or model call.");
    const receipt=await runResearch(approval,{assertLive:assertRunLive,signal:runScope.current!.controller.signal,assertBeforeSend:()=>assertNavigationScope(reviewed)});
    await assertNavigationScope(reviewed);
    setPending({kind:"research_result",receipt,scope:reviewed});
    report(receipt.status==="no_evidence"?"No usable public evidence was retrieved. No answer was fabricated.":`Retrieved ${receipt.sources.length} public source records in ${receipt.requests} bounded requests (${receipt.status}). Review excerpts and limitations.`);
  }
  async function reviewBrowserSearch(query:string){
    if(!pending||pending.kind!=="research")throw Error("No current research request.");
    const reviewed=pending.scope;await assertNavigationScope(reviewed);
    const plan=searchPlan(query);if(!plan)throw Error("Enter an ordinary public search query. No tab opened.");
    setPending({kind:"navigation",plan,scope:reviewed});
    report("Review the exact public search query and URL. No search opened or summarized.");
  }
  async function approveApp(approval:AppApproval){
    if(!pending||pending.kind!=="app_open"||approval.app!==pending.app)throw Error("No matching local app approval.");
    const reviewed=pending.scope;await assertNavigationScope(reviewed);
    // One approved request; no stale retry or cancellation message claiming no launch.
    resetTask();setNotice("Requesting the exact approved Windows app. It may change focus.");
    const receipt=await openNativeApp(approval,{assertLive:assertRunLive,signal:runScope.current!.controller.signal,assertBeforeSend:()=>assertNavigationScope(reviewed)});
    assertRunLive();resetTask();
    report(`Windows accepted the ${nativeAppLabels[receipt.app]} launch request (process ${receipt.pid}). Verify the visible application.`);
  }
  async function saveResearch(){
    if(!pending||pending.kind!=="research_result")throw Error("No research evidence to save.");
    await assertNavigationScope(pending.scope);
    const text=formatResearchEvidence(pending.receipt),name=safeName(pending.receipt.query,"research-evidence.txt");
    download(text,name,"text/plain;charset=utf-8");
    const detail=`${pending.receipt.sources.length} source records with explicit limits. Check browser Downloads.`;
    setLastExport({name,detail});report(`Download requested: ${name}. ${detail}`);
  }
  async function savePageExcerpt(){
    if(!pending||pending.kind!=="page_excerpt")throw Error("No page evidence to save.");
    await ensureTab(pending.page.tabId);
    const text=formatPageExcerpt(pending.result),name=safeName(pending.page.snapshot.title,"page-evidence.txt");
    download(text,name,"text/plain;charset=utf-8");setLastExport({name,detail:"Exact local source excerpts. Check browser Downloads."});
    report(`Download requested: ${name}. Exact excerpts with source limits.`);
  }
  async function optionalPageDraft(){
    if(!pending||pending.kind!=="page_excerpt")throw Error("No reviewed local evidence.");
    const {page,source,result,saveRequested}=pending;
    await ensureTab(page.tabId);
    if(!source.trim())throw Error("No visible source to use.");
    const generation:Generation=result.kind==="page_summary"
      ?{mode:"summary",instruction:"Summarize only the approved page source.",scope:"page"}
      :{mode:"answer",instruction:"Draft an answer only from the approved page source. If it does not contain the answer, say so. Question: "+result.question,scope:"page",purpose:"contextual_answer"};
    generation.saveRequested=saveRequested;
    const engine=await inspectEngine();assertRunLive();
    if(engine.requiresConsent){setPending({kind:"provider",page,engine,request:generation,source});report("Review the exact task and source scope before using the optional model. No data sent.");return;}
    await completeGeneration(page,generation,source,engine);
  }
  function beginManualForm(page:BoundPage,supplied?:{label:string;value:string}[],fromSelection=false){
    const fields=page.snapshot.fields.filter(f=>matchField(page.snapshot,f.label)?.id===f.id);
    if(!fields.length)throw Error("No unique eligible ordinary text fields found. Complete the form manually.");
    let known:Record<string,string>={};
    const selected=fromSelection?selectedFactAnswers(page.snapshot):undefined;
    const reviewedFacts=selected?selected.answers:supplied;
    if(reviewedFacts){
      const resolved=resolveAssignments(page.snapshot,reviewedFacts);
      if(resolved.error)throw Error(resolved.error);
      known=Object.fromEntries(resolved.mutations.map(m=>[m.fieldId,m.value]));
    }
    setFormAnswers(known);setPending({kind:"form_questions",page,fields});
    const accepted=Object.keys(known).length;
    report(`Found ${fields.length} unique eligible fields. ${accepted?accepted+" exact "+(fromSelection?"selected-text":"supplied")+" answer(s) prefilled in this review; ":""}${fields.length-accepted} remaining. ${selected?(selected.truncated?"Selected text may be truncated. Select a shorter complete set of facts. ":accepted?"Only exact label/value lines from selected text were copied. ":"No unique safe label/value lines found in selected text. ")+(selected.omitted>0?selected.omitted+" unmatched/unsafe entries skipped. ":"")+(selected.ambiguous>0?selected.ambiguous+" ambiguous/duplicate keys ignored. ":""):""}Enter only known facts or leave blank to skip. Nothing guessed or written.`);
  }
  async function prepareFormAnswers(){
    if(!pending||pending.kind!=="form_questions")throw Error("No question review is active.");
    await ensureTab(pending.page.tabId);
    const assignments=pending.fields.flatMap(f=>formAnswers[f.id]?.trim()?[{label:f.label,value:formAnswers[f.id]}]:[]);
    if(!assignments.length)throw Error("Enter at least one known answer. No edits made.");
    const reviewed=resolveAssignments(pending.page.snapshot,assignments);
    if(reviewed.error)throw Error(reviewed.error);
    const handoff={answered:reviewed.mutations.length,skipped:pending.fields.length-reviewed.mutations.length};
    setPending({kind:"fill",page:pending.page,mutations:reviewed.mutations,manualHandoff:handoff});setFormAnswers({});
    report(`Prepared ${handoff.answered} exact user-provided answer(s); ${handoff.skipped} eligible fields skipped. Review and apply; complete remaining questions and submit manually.`);
  }
  async function openProfileReview(){
    if(!pending||(pending.kind!=="profile"&&pending.kind!=="form_questions")||!onProfileFill)throw Error("Saved profile review is not available in this edition.");
    await ensureTab(pending.page.tabId);clearVoiceQueue();resetTask();onProfileFill();
  }
  async function previewGuide(tabId:number,steps:GuideStep[],next:number,panelVersion:number,completed:string[],expectedPageKey?:string,directSafe=false){
    assertRunLive();guardPanelVersion(panelVersion);await ensureTab(tabId);guideTab.current={tabId,panelVersion};
    const message={type:"HUSH_GUIDE_PREVIEW",step:steps[next],expectedPageKey};
    let response:GuidePreview|undefined;
    try{response=await scopedSendMessage(actionsApi,tabId,message);}
    catch{
      assertRunLive();if(expectedPageKey)throw Error("The reviewed document changed. Guide stopped.");
      await scopedExecuteScript(actionsApi,tabId,["src/content-script.js"]);await ensureTab(tabId);
      response=await scopedSendMessage(actionsApi,tabId,message);
    }
    await ensureTab(tabId);assertRunLive();guardPanelVersion(panelVersion);
    if(!response?.ok||!validateStep(response.step)||JSON.stringify(response.step)!==JSON.stringify(steps[next])||typeof response.token!=="string"||!response.token||typeof response.pageKey!=="string"||(expectedPageKey!==undefined&&response.pageKey!==expectedPageKey)){
      cancelGuide();throw Error(response&&!response.ok?response.error:"No matching reviewed guide preview. Nothing executed.");
    }
    const reviewed:GuideReview={kind:"guide",tabId,steps,next,preview:response,panelVersion,completed};
    if(directSafe&&steps.every(step=>step.kind==="scroll"||step.kind==="point"))return executeGuideReview(reviewed,true);
    setPending(reviewed);
    report(`Step ${next+1} of ${steps.length}: ${response.description}. Review the highlighted action.`);
  }
  async function executeGuide(){
    if(!pending||pending.kind!=="guide")throw Error("No reviewed guide step.");
    return executeGuideReview(pending,false);
  }
  async function executeGuideReview(reviewed:GuideReview,directSafe:boolean){
    await ensureTab(reviewed.tabId);guardPanelVersion(reviewed.panelVersion);
    const result:GuideResult=await scopedSendMessage(actionsApi,reviewed.tabId,{type:"HUSH_GUIDE_EXECUTE",token:reviewed.preview.token});
    assertRunLive();
    if(!result?.ok){resetTask();throw Error(result?.error||"Guide step not verified. No further step attempted.");}
    if(result.undoId)setLastUndo({tabId:reviewed.tabId,undoId:result.undoId});
    const completed=[...reviewed.completed,result.description];
    if(reviewed.next+1>=reviewed.steps.length){guideTab.current=null;resetTask();report(`Verified ${completed.length} reviewed guide step${completed.length===1?"":"s"}. ${result.description} No additional step attempted.`);return;}
    try{await previewGuide(reviewed.tabId,reviewed.steps,reviewed.next+1,reviewed.panelVersion,completed,reviewed.preview.pageKey,directSafe);}
    catch(error){resetTask();throw Error(`${completed.length} step${completed.length===1?"":"s"} verified; guide stopped before next action. ${error instanceof Error?error.message:"Review failed."}`);}
  }

  function editHeardCommand(){
    if(busy||!heardCommand)return;
    // Keep precisely what the recognizer heard, including case/punctuation.
    // Discard this pending review and let the user edit; never silently correct a value.
    resetTask();clearVoiceQueue();setCommand(heardCommand);setExpanded(true);setHeardCommand("");
    report("Review or correct the heard command, then choose Do task. Nothing new was executed.");
  }
  async function approveVoiceExport(){
    if(!pending||pending.kind!=="voice_export")throw Error("No spoken export to review.");
    const reviewed=pending;await ensureTab(reviewed.page.tabId);
    if(reviewed.mode==="table"){
      if(!reviewed.tableId)throw Error("No reviewed table.");
      return exportOne(reviewed.page,reviewed.tableId);
    }
    if(!reviewed.source?.trim())throw Error("No reviewed source text.");
    const name=safeName(reviewed.page.snapshot.title,"text.txt");
    download(reviewed.source,name,"text/plain;charset=utf-8");
    setLastExport({name,detail:`${Array.from(reviewed.source).length} characters of bounded visible/selected text. Check browser Downloads.`});
    resetTask();report(`Download requested: ${name}. Check browser Downloads.`);
  }
  async function exportOne(page: BoundPage, selected: string) {
    await ensureTab(page.tabId);
    const receipt: ExportReceipt = await scopedSendMessage(actionsApi, page.tabId, { type: "HUSH_TASK_EXPORT", snapshotId: page.snapshot.id, tableId: selected });
    assertRunLive();
    if (!receipt?.ok || !receipt.text) throw new Error(receipt?.error || "Table export failed.");
    await ensureTab(page.tabId);
    const name = safeName(page.snapshot.title, selected + ".csv");
    download(receipt.text, name, "text/csv;charset=utf-8");
    const detail = `${receipt.rows} rows${receipt.truncated ? " (bounded preview; some data omitted)" : ""}. Check browser Downloads.`;
    setLastExport({ name, detail }); resetTask(); report(`Download requested: ${name}. ${detail}`);
  }

  async function saveGenerated() {
    if(pending?.kind==="research_result")return saveResearch();
    if(pending?.kind==="page_excerpt")return savePageExcerpt();
    if (!pending || pending.kind !== "generated") throw new Error("No generated artifact to save.");
    await ensureTab(pending.page.tabId);
    const name = safeName(pending.page.snapshot.title, pending.mode + ".txt");
    download(pending.text, name, "text/plain;charset=utf-8");
    const detail = `${Array.from(pending.text).length} characters. Check browser Downloads.`;
    setLastExport({ name, detail }); report(`Download requested: ${name}. ${detail}`);
  }

  async function copyGenerated() {
    if(pending?.kind==="page_excerpt"){await ensureTab(pending.page.tabId);await navigator.clipboard.writeText(formatPageExcerpt(pending.result));assertRunLive();report("Copied exact page excerpts.");return;}
    if(pending?.kind==="research_result"){
      await assertNavigationScope(pending.scope);await navigator.clipboard.writeText(formatResearchEvidence(pending.receipt));assertRunLive();report("Copied the retrieved evidence and limitations.");return;
    }
    if (!pending || pending.kind !== "generated") throw new Error("No generated text to copy.");
    assertRunLive();await navigator.clipboard.writeText(pending.text);assertRunLive();
    report(`Copied ${Array.from(pending.text).length} characters to clipboard.`);
  }

  async function applyPending() {
    if (!pending || (pending.kind !== "fill" && pending.kind !== "generated")) throw new Error("No reviewed edits to apply.");
    let mutations: Mutation[];
    if (pending.kind === "fill") mutations = pending.mutations;
    else {
      if (pending.purpose==="planning" || (pending.mode !== "draft_reply" && pending.mode !== "draft_text")) throw new Error("This result is an artifact, not a page edit.");
      if (!target) throw new Error("Choose a reviewed editable field first.");
      mutations = [{ fieldId: target, value: pending.text }];
    }
    return applyExact(pending.page,mutations,false,pending.kind==="fill"?pending.manualHandoff:undefined);
  }
  async function applyExact(page:BoundPage,mutations:Mutation[],direct:boolean,handoff?:{answered:number;skipped:number}){
    await ensureTab(page.tabId);
    if(direct){
      // The existing cursor/field proof is required before direct edits. No model or guessed field.
      const point=await scopedSendMessage(actionsApi,page.tabId,{type:"HUSH_TASK_POINT",snapshotId:page.snapshot.id,fieldId:mutations[0].fieldId});
      assertRunLive();if(!point?.ok)throw Error("The target field could not be verified. Nothing changed.");
      await ensureTab(page.tabId);
    }
    try{
      const result: Receipt = await scopedSendMessage(actionsApi,page.tabId,{
        type:"HUSH_TASK_APPLY",snapshotId:page.snapshot.id,mutations,...(direct?{direct:true}:{}),
      });
      assertRunLive();
      if(!result?.ok||result.applied<1||!result.undoId)throw Error(result?.error||"No verified field changes.");
      setLastUndo({tabId:page.tabId,undoId:result.undoId});
      resetTask();report(direct?`Updated and verified ${result.applied} field${result.applied===1?"":"s"}. Undo available. Not submitted.${handoff?.skipped?" "+handoff.skipped+" unspecified fields left unchanged.":""}`:`Applied and verified ${result.applied} field${result.applied===1?"":"s"}. ${handoff?handoff.skipped+" eligible fields were skipped. Complete remaining questions, protected controls and submission yourself. ":""}Hush did not click Submit or Send. Undo is available.`);
    }finally{if(direct&&runIsLive())void scopedSendMessage(actionsApi,page.tabId,{type:"HUSH_TASK_CURSOR_CLEAR"}).catch(()=>{});}
  }
  function askForLabel(page:BoundPage,value:string|undefined,questions:number){
    if(!mayAsk(questions)){resetTask();throw Error("Couldn't identify the intended field after two questions. No edits made.");}
    setPending({kind:"clarify_label",page,value,questions:questions+1});
    setExpanded(true);report("Which field? "+page.snapshot.fields.map(f=>f.label).join(", ").slice(0,240));
  }
  function askForValue(page:BoundPage,field:Field,questions:number){
    if(!mayAsk(questions)){resetTask();throw Error("Still missing the exact value after two questions. No edits made.");}
    setPending({kind:"clarify_field",page,field,questions:questions+1});
    setExpanded(true);report("What should I put in "+field.label+"?");

  }

  async function undoLast() {
    if (!lastUndo) throw new Error("No current edit to undo.");
    await ensureTab(lastUndo.tabId);
    const result: Receipt = await scopedSendMessage(actionsApi, lastUndo.tabId, { type: "HUSH_TASK_UNDO", undoId: lastUndo.undoId });
    assertRunLive();
    if (!result?.ok) { setLastUndo(null); throw new Error(result?.error || "Undo failed; inspect the page."); }
    setLastUndo(null); resetTask(); report(`Restored and verified ${result.applied} field${result.applied === 1 ? "" : "s"}.`);
  }

  async function perform(action: () => void | Promise<void>) {
    if (operationLock.current||!mounted.current) return;
    runScope.current={controller:new AbortController(),panelVersion:capturePanelVersion()};
    operationLock.current=true;setBusy(true); onBusyChange?.(true); setError(false); setNotice(design?"Working…":"Working on your reviewed task…");
    try { assertRunLive();await action(); }
    catch (e) { if(runIsLive())report(e instanceof Error ? e.message : "Task failed. Nothing was confirmed.", true); }
    finally { const live=runIsLive();runScope.current=null;operationLock.current=false;if(live){setBusy(false);onBusyChange?.(false);} }
  }

  function run(raw: string, queued?:QueuedVoice) {
    if (operationLock.current) return;
    const request = raw.trim();
    setActiveRequest(request); setHeardCommand(queued?request:""); log("You", request); setCommand(""); if(compact&&!friendlyReviewEdition)setExpanded(false);
    void perform(async () => {
      if(queued){
        const now=await activeTabInfo();assertRunLive();
        if(now.tabId!==queued.tabId||now.windowId!==queued.windowId||(queued.url!==null&&now.url!==queued.url)){clearVoiceQueue();throw Error("Page changed since the voice command. Waiting queue cleared; repeat the task on the correct page.");}
      }
      const normalized=design?normalizeActionRequest(request):request;
      const plan = planTask(normalized);
      if(design&&(pending?.kind==="clarify_field"||pending?.kind==="clarify_label")){
        if(/^(?:cancel|stop)[.!]?$/i.test(request)){resetTask();report("Cancelled. Nothing changed.");return;}
        // A reworded repeat of the same incomplete field task consumes the same budget.
        const sameMissing=missingFieldLabel(normalized);
        if(sameMissing&&pending.kind==="clarify_field"&&matchField(pending.page.snapshot,sameMissing)?.id===pending.field.id){
          askForValue(pending.page,pending.field,pending.questions??1);return;
        }
        if(sameMissing&&pending.kind==="clarify_label"&&!matchField(pending.page.snapshot,sameMissing)){
          askForLabel(pending.page,pending.value,pending.questions);return;
        }
        // Distinguish exact clarification answers from a fresh instruction.
        if(!isNewOrProtectedCommand(request)&&plan.kind==="unknown"){
          const current=pending;await ensureTab(current.page.tabId);
          if(current.kind==="clarify_label"){
            const field=matchField(current.page.snapshot,request);
            if(!field){askForLabel(current.page,current.value,current.questions);return;}
            if(current.value===undefined){askForValue(current.page,field,current.questions);return;}
            const resolved=resolveAssignments(current.page.snapshot,[{label:field.label,value:current.value}]);
            if(resolved.error)throw Error(resolved.error);
            return applyExact(current.page,resolved.mutations,true);
          }
          const unquoted=request.replace(/^["']|["']$/g,"");
          const resolved=resolveAssignments(current.page.snapshot,[{label:current.field.label,value:unquoted}]);
          if(resolved.error){askForValue(current.page,current.field,current.questions??1);return;}
          return applyExact(current.page,resolved.mutations,true);
        }
        // A new task supersedes the old clarification. Never write a command into a field.
        resetTask();
      }
      if(!design&&friendlyReviewEdition&&pending?.kind==="clarify_field"){
        if(/^cancel[.!]?$/i.test(request)){resetTask();report("No problem. Nothing changed.");return;}
        if(plan.kind==="unknown"){
          const {page,field}=pending;
          await ensureTab(page.tabId);assertRunLive();
          const resolved=resolveAssignments(page.snapshot,[{label:field.label,value:request}]);
          if(resolved.error)throw Error(resolved.error);
          resetTask();setPending({kind:"fill",page,mutations:resolved.mutations});report("I have the value. Check it before I fill this field.");return;
        }
      }
      const localReply=design?(shortReply(request)||friendlyLocalReply(request)):friendlyReviewEdition?friendlyLocalReply(request):null;
      if(localReply){resetTask();report(localReply);return;}
      if (plan.kind === "control") {
        if (plan.name === "apply") return applyPending();
        if (plan.name === "undo") return undoLast();
        if (plan.name === "copy") return copyGenerated();
        if (pending?.kind === "tables") {
          if (!tableId) throw new Error("Choose a table before exporting.");
          return exportOne(pending.page, tableId);
        }
        return saveGenerated();
      }
      resetTask(); setLastExport(null);setLastNavigation(null);
      if(friendlyReviewEdition&&plan.kind==="unknown"){
        const label=missingFieldLabel(normalized);
        if(label){
          const page=await scanPage(assertRunLive);const field=matchField(page.snapshot,label);
          if(field){if(design){askForValue(page,field,0);return;}setPending({kind:"clarify_field",page,field});setExpanded(true);report("What should I put in "+field.label+"?");return;}
          if(design&&page.snapshot.fields.length){askForLabel(page,undefined,0);return;}
        }
      }
      if (plan.kind === "unknown") throw new Error(friendlyReviewEdition?"I’m not sure what to do with that yet. "+plan.reason:plan.reason);
      if(plan.kind==="navigation"||plan.kind==="research"||plan.kind==="app_open"){
        const scope=await captureNavigation();
        if(plan.kind==="navigation"){if(design&&!queued)return performNavigation(plan,scope);setPending({kind:"navigation",plan,scope});report(plan.action==="search"?"Review the exact public search query and destination. No website opened yet.":"Review the exact website destination. No new tab opened yet.");}
        else if(plan.kind==="research"){setPending({kind:"research",request:plan,scope});report("Research requires real source retrieval. No sources retrieved and no research result generated yet.");}
        else {setPending({kind:"app_open",app:plan.app,scope});report("Opening this native app needs the optional paired local launcher. No app opened.");}
        return;
      }
      if(plan.kind==="guide"){
        const tabId=await activeTab();await previewGuide(tabId,plan.steps,0,capturePanelVersion(),[],undefined,design&&!queued);return;
      }
      // Task-only planning/answers do not scan the webpage or send its text.
      const taskOnly=plan.kind==="model"&&plan.scope==="task";
      let page:BoundPage;
      if(taskOnly){const tabId=await activeTab();page={tabId,snapshot:{id:"",title:"Task only",fields:[],tables:[],pageText:"",selectedText:""}};}
      else {setNotice("Reading the active page…");page=await scanPage(assertRunLive);}
      assertRunLive();
      if(queued){const now=await activeTabInfo();assertRunLive();if(page.tabId!==queued.tabId||now.tabId!==queued.tabId||now.windowId!==queued.windowId||(queued.url!==null&&now.url!==queued.url)){clearVoiceQueue();throw Error("Page changed before task execution. Waiting queue cleared.");}}
      if(plan.kind==="profile"){
        // General Tasks deliberately omits some ordinary personal fields
        // (email/phone). Only the separately authorized Profile scan determines
        // eligible profile fields after unlock, so do not veto it here.
        setPending({kind:"profile",page,request:plan});
        report(plan.registration?"Registration preparation only. Review ordinary fields with your saved details; complete passwords, verification, CAPTCHA, payment, agreement and submission yourself.":"Review saved details for this form. Nothing filled yet.");
        return;
      }
      if(plan.kind==="form_questions"){
        if(design&&!queued&&(plan.answers||plan.source==="selected")){
          const facts=plan.answers??selectedFactAnswers(page.snapshot).answers;
          const resolved=resolveAssignments(page.snapshot,facts);
          if(resolved.error)throw Error(resolved.error);
          if(resolved.mutations.length)return applyExact(page,resolved.mutations,true,{answered:resolved.mutations.length,skipped:Math.max(0,page.snapshot.fields.length-resolved.mutations.length)});
        }
        beginManualForm(page,plan.answers,plan.source==="selected");
        return;
      }
      if (plan.kind === "fill") {
        const result = resolveAssignments(page.snapshot, plan.assignments);
        if (result.error&&design&&plan.assignments.length===1&&page.snapshot.fields.length&&!matchField(page.snapshot,plan.assignments[0].label)){
          // Do not ask about or suggest a replacement for a clearly protected field.
          if(isNewOrProtectedCommand(plan.assignments[0].label)||/\b(?:name|email|phone|address|card|bank|login|username|verification|secret|token|pin|code)\b/i.test(plan.assignments[0].label))throw Error(result.error);
          askForLabel(page,plan.assignments[0].value,0);return;
        }
        if (result.error) throw new Error(result.error + (page.snapshot.fields.length ? " Available fields: " + page.snapshot.fields.map(f => f.label).join(", ").slice(0, 250) : " No eligible text fields."));
        if(design&&!queued)return applyExact(page,result.mutations,true);
        setPending({ kind: "fill", page, mutations: result.mutations });
        report(`Ready to edit ${result.mutations.length} field${result.mutations.length === 1 ? "" : "s"} on ${page.snapshot.title || "this page"}. Review and apply.`);
        return;
      }
      if (plan.kind === "table") {
        const tables = page.snapshot.tables;
        const selected = plan.choice !== undefined ? tables[plan.choice - 1] : tables.length === 1 ? tables[0] : undefined;
        if (selected){
          if(queued){setPending({kind:"voice_export",page,mode:"table",tableId:selected.id});report(`Review the spoken request to export ${selected.label}. No download created yet.`);return;}
          return exportOne(page, selected.id);
        }
        if (!tables.length || plan.choice !== undefined) throw new Error("Requested table not found. No download created.");
        setPending({ kind: "tables", page }); setTableId(tables[0].id);
        report(`Found ${tables.length} tables. Choose the one to export.`);
        return;
      }
      const source = taskOnly?"":page.snapshot.selectedText || page.snapshot.pageText;
      if (plan.kind === "page_text") {
        if (!source.trim()) throw new Error("No visible page or selected text found.");
        if(queued){setPending({kind:"voice_export",page,mode:"page_text",source});report("Review the spoken request to save visible page text. No download created yet.");return;}
        const name = safeName(page.snapshot.title, "text.txt");
        await ensureTab(page.tabId);
        download(source, name, "text/plain;charset=utf-8");
        const detail = `${Array.from(source).length} characters${Array.from(source).length >= 5999 ? " (bounded source; more may exist)" : ""}. Check browser Downloads.`;
        setLastExport({ name, detail }); report(`Download requested: ${name}. ${detail}`); return;
      }
      if ((plan.mode === "summary" || plan.mode === "explain") && !source.trim()) throw new Error("No visible page text to use.");
      // Model-free first for a plain current-page summary or factual source question.
      // User can explicitly review an optional model draft without losing the fast local path.
      if(plan.kind==="model"&&((plan.mode==="summary"&&quickPageSummary(plan.instruction))||plan.purpose==="contextual_answer")){
        await ensureTab(page.tabId);
        const result=pageExcerpt(plan.instruction,source,plan.mode==="summary");
        setPending({kind:"page_excerpt",result,page,source,saveRequested:!queued&&plan.saveRequested});
        if(!queued&&plan.saveRequested){const name=safeName(page.snapshot.title,"page-evidence.txt");download(formatPageExcerpt(result),name,"text/plain;charset=utf-8");setLastExport({name,detail:"Exact local source excerpts. Check browser Downloads."});report("Download requested: "+name+". Exact source excerpts.");return;}
        report(result.status==="evidence"?`Selected ${result.excerpts.length} exact source excerpt(s) locally. No model or network call. Check the source.`:"No sufficiently relevant visible source evidence. No answer was invented.");
        return;
      }
      const generation:Generation = { mode: plan.mode, instruction: plan.instruction, saveRequested: queued?false:plan.saveRequested,scope:plan.scope,purpose:plan.purpose };
      if(plan.purpose==="contextual_answer")generation.instruction="Use only the approved source text to answer this question. If evidence is missing, say that it is missing; do not invent personal facts or citations. Question: "+plan.instruction;
      if(plan.purpose==="planning")generation.instruction="Draft a proposed plan only. Clearly label assumptions and missing checks. Do not claim any source retrieval, execution or completed work. Task: "+plan.instruction;
      setNotice(friendlyReviewEdition?"Finding the best available answer…":"Checking the Action Engine destination without sending task or page text.");
      const engine = await inspectEngine();assertRunLive();
      if (engine.requiresConsent) {
        setPending({ kind: "provider", page, engine, request: generation, source });
        report(`Approval required for ${engine.routes ? "the provider group" : providerLabel(engine.provider)}. No task or page text sent to the provider.`);
        return;
      }
      await completeGeneration(page, generation, source, engine);
    });
  }

  async function completeGeneration(page: BoundPage, request: Generation, source: string, engine: EngineDescriptor, approval?: { confirmed: true; includePageContext: boolean; pairingCode: string; routeReviewed?: true }) {
    await ensureTab(page.tabId);
    setNotice(engine.mode === "local" ? "Generating locally; no page data goes to a cloud provider." : `Generating via ${engine.routes ? "the approved provider group" : providerLabel(engine.provider)} using only the approved text.`);
    const result = await generateText(engine, request.mode, request.instruction, source, approval, {assertLive:assertRunLive,signal:runScope.current!.controller.signal});
    assertRunLive();
    if (request.mode === "draft_reply" || request.mode === "draft_text") {
      const matches = page.snapshot.fields.filter(f => /\b(message|reply|comment|feedback|response|description)\b/i.test(f.label));
      if (matches.length === 1) setTarget(matches[0].id);
    }
    setPending({ kind: "generated", page, text: result.text, mode: request.mode, model: result.model, method: result.method, timingMs: result.timingMs, engine: result.engine,scope:request.scope,purpose:request.purpose });
    const locationLabel = result.engine.mode === "local" ? "locally" : `via ${providerLabel(result.engine.provider)}`;
    if (result.attemptedProviders && result.attemptedProviders.length > 1) report(`Approved fallback route attempted: ${result.attemptedProviders.map(r => providerLabel(r.provider)).join(" → ")}; result from ${providerLabel(result.engine.provider)}.`);
    if (request.saveRequested) {
      await ensureTab(page.tabId);
      const name = safeName(page.snapshot.title, request.mode + ".txt");
      download(result.text, name, "text/plain;charset=utf-8");
      const detail = `${Array.from(result.text).length} characters prepared ${locationLabel}${request.purpose==="planning"?" (unverified plan draft; no research or execution)":request.purpose==="contextual_answer"?" (draft answer; check reviewed evidence)":""}${result.method === "extractive_fallback" ? " (source extract; model draft not grounded)" : ""}. Review file accuracy; check browser Downloads.`;
      setLastExport({ name, detail }); report(`Download requested: ${name}. ${detail}`);
    } else {
      const prefix = result.engine.mode === "local" ? "Local" : providerLabel(result.engine.provider);
      report(request.purpose==="planning"?"Proposed plan draft ready. No research, deployment or task execution occurred; review assumptions.":request.purpose==="contextual_answer"?"Draft answer from the reviewed page. Verify against its text; unsupported facts are not verified.":request.mode.startsWith("draft") ? `${prefix} draft ready. Apply text after review, copy it, or save it. Hush will not click Send.` :
        result.method === "extractive_fallback" ? `${prefix} draft was not source-grounded. Source extract ready to review/save instead.` : `${prefix} model result ready. Review and save or copy.`);
    }
  }

  async function approveProvider(includePageContext: boolean) {
    if (!pending || pending.kind !== "provider") throw new Error("No provider approval pending.");
    const approved = pending;
    if (!includePageContext && (approved.request.mode === "summary" || approved.request.mode === "explain" || approved.request.purpose==="contextual_answer")) throw new Error("This page analysis needs page text; use the offline engine if you don't want to share it.");
    const source = includePageContext ? approved.source : "";
    const code = friendlyReviewEdition?await managedPair("action"):pairingCode.trim();
    assertRunLive();
    if (!code) throw new Error("Enter the temporary code from the shared Action Engine terminal.");
    resetTask(); // one approval, one request; any retry requires review again
    await completeGeneration(approved.page, approved.request, source, approved.engine, { confirmed: true, includePageContext, pairingCode: code, ...(approved.engine.routes ? { routeReviewed: true as const } : {}) });
  }

  function submit(event: FormEvent) { event.preventDefault(); if (command.trim()) run(command); }

  const closeOutput=()=>{if(busy)return;resetTask();setNotice("");setActiveRequest("");setHeardCommand("");setLastExport(null);setLastNavigation(null);setShowHistory(false);};
  const outputVisible=needsDesignOutput(busy,notice,pending,lastExport,lastNavigation,showHistory);
  const bar=compactBar?.(text=>{setCommand(text);setExpanded(true);},busy,expanded,()=>setExpanded(v=>!v),enqueueVoice,clearVoiceQueue);
  const isDraft = pending?.kind === "generated" && pending.purpose!=="planning" && (pending.mode === "draft_reply" || pending.mode === "draft_text");
  return (
    <section className={"hush-task-panel"+(compact?" hush-compact-tasks":"")} aria-label="Hush tasks">
      {compact&&!design&&bar}
      {compact&&(voiceQueue.length>0||queueInfo)&&<section className="hush-activity-glass" aria-label="Voice task queue">
        <div className="hush-activity-header"><strong>{voiceQueue.length} waiting {voiceQueue.length===1?"task":"tasks"}</strong>{voiceQueue.length>0&&<button aria-label="Clear waiting tasks" onClick={clearVoiceQueue}>×</button>}</div>
        {queueInfo&&<p role="status">{queueInfo}</p>}
        {voiceQueue.length>0&&<><small>{pending?"Waiting for current review":"Tasks run one at a time"}</small><ol className="hush-waiting-list">{voiceQueue.map(v=><li key={v.id}>{v.request}</li>)}</ol></>}
      </section>}
      {!compact && <header>{friendly ? <><span className="hush-task-eyebrow">YOUR BROWSER WORKSPACE</span><h1>Let’s get things done.</h1><p>Start listening or type a task. You decide whether to hear a response.</p></> : <><span className="hush-task-eyebrow">LIGHTWEIGHT · NO MODEL REQUIRED FOR PAGE ACTIONS</span><h1>What should Hush do?</h1><p>Fill, undo and export are free and run in your browser. AI generation needs an explicitly configured engine.</p></>}</header>}
      {(!compact || expanded) && <form onSubmit={submit} className="hush-task-form hush-command-form">
        {design&&bar}
        {!compact && friendly && commandAddon?.(setCommand, busy)}
        <label htmlFor="hush-task-command">{friendlyReviewEdition?"Ask Hush or give it a task":friendly ? "Transcript / typed task" : "Task"}</label>
        <textarea id="hush-task-command" value={command} onChange={e => {if(design){window.dispatchEvent(new Event("hush-voice-stop"));}setCommand(e.target.value);}} rows={compact?1:3}
          placeholder={pending?.kind==="clarify_field"?"Enter "+pending.field.label+"…":pending?.kind==="clarify_label"?"Enter exact field label…":design?"What would you like to do?":textOnlyEdition?"Ask Hush or type a task…":friendlyReviewEdition?"Ask anything, or say what to do…":"Fill Feedback with Clear and practical examples."} disabled={busy}
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (command.trim()) run(command); } }} />
        {!compact && !friendly && commandAddon?.(setCommand, busy)}
        {design?<div className="hush-design-tools">
          {commandAddon?.(setCommand,busy)}
          {lastUndo&&!outputVisible&&<button type="button" onClick={()=>void perform(undoLast)} disabled={busy}>Undo</button>}
          {entries.length>0&&!outputVisible&&<button type="button" className="hush-design-history" onClick={()=>setShowHistory(true)}>History</button>}
          <button className="hush-design-send" aria-label="Send command" title="Send command" type="submit" disabled={!command.trim()||busy}><svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M3 3l18 9-18 9 3-8 9-1-9-1z"/></svg></button>
        </div>:<button className="hush-task-primary" type="submit" disabled={!command.trim() || busy}>{busy ? "Working…" : friendlyReviewEdition?"Send":"Do task"}</button>}
      </form>}
      {(!compact || expanded) && !friendlyReviewEdition && <div className="hush-task-chips" aria-label="Quick actions">
        <button onClick={() => run("Export table")} disabled={busy}>Export table</button>
        <button onClick={() => run("Summarize this page")} disabled={busy}>Summarize</button>
        <button onClick={() => run("Save page text")} disabled={busy}>Save text</button>
        <button onClick={() => setCommand("Draft a reply ")} disabled={busy}>Draft reply</button>
      </div>}
      {(design?outputVisible:true)&&<div className={design?"hush-design-output":"hush-task-results"}>{design&&<header className="hush-output-heading"><strong>{busy?"Working":pending&&pending.kind!=="generated"&&pending.kind!=="research_result"&&pending.kind!=="page_excerpt"?"Review":"Summary"}</strong><button type="button" aria-label="Close output panel" title="Close output panel" disabled={busy} onClick={closeOutput}>×</button></header>}
      {compact&&(busy||notice||pending)&&<section aria-label="Task activity" className={"hush-activity-glass hush-action-activity"+(busy?" is-working":"")+(error?" is-error":"")}>
        <div className="hush-activity-header"><span className="hush-activity-signal" aria-hidden="true"/><strong>{busy?"Working":error?"Needs attention":(pending?.kind==="clarify_field"||pending?.kind==="clarify_label")?"Clarification":pending?"Waiting for your review":"Task update"}</strong>{!design&&!busy&&!pending&&<button aria-label="Dismiss status" onClick={()=>{setNotice("");setActiveRequest("");}}>×</button>}</div>
        {activeRequest&&<div className="hush-activity-request">{activeRequest}</div>}
        {heardCommand&&!busy&&<button type="button" aria-label="Edit heard command" onClick={editHeardCommand}>Edit heard command</button>}
        <p role={error?"alert":"status"}>{notice||"Working on your request…"}</p>
        {!busy&&!pending&&notice&&responseAddon?.(notice,false)}
      </section>}
      {!compact&&(!friendly || notice) && <p role={error ? "alert" : "status"} className={"hush-task-notice" + (error ? " hush-task-error" : "")}>{notice}</p>}
      {!compact&&friendly && notice && !busy && !pending && <button onClick={()=>setNotice("")}>Dismiss status</button>}
      {pending?.kind === "navigation" && (
        <div className="hush-task-card" aria-label="Browser navigation review">
          <h2>{pending.plan.action==="search"?"Review web search":"Review website"}</h2>
          {pending.plan.query&&<><strong>Exact public query</strong><pre className="hush-task-output">{pending.plan.query}</pre></>}
          <strong>Destination URL</strong><pre className="hush-task-output">{pending.plan.url}</pre>
          <p>Only a new tab will be created in this browser window. No page text, cookies or credentials will be read. {pending.plan.action==="search"?"The approved query will go to the search engine. Results are not yet retrieved or summarized.":"The website can still redirect or fail to load."}</p>
          <button className="hush-task-primary" disabled={busy} onClick={()=>void perform(()=>performNavigation(pending.plan,pending.scope))}>Open reviewed tab</button>
          <button disabled={busy} onClick={()=>{resetTask();report("Navigation cancelled. No tab opened.");}}>Cancel</button>
        </div>
      )}
      {pending?.kind === "research" && <ResearchReview key={pending.request.query} query={pending.request.query}
        initialSources={pending.request.intent==="search_summary"?["wikipedia"]:undefined}
        busy={busy} onApprove={approval=>void perform(()=>approveResearch(approval))}
        onOpenSearch={query=>void perform(()=>reviewBrowserSearch(query))}
        onCancel={()=>{resetTask();report("Research dismissed. No public query sent.");}}/>}
      {pending?.kind === "research_result" && <ResearchResult receipt={pending.receipt} busy={busy}
        onSave={()=>void perform(saveResearch)} onClose={()=>{resetTask();setNotice("");setActiveRequest("");}}/>}
      {pending?.kind === "page_excerpt" && <PageExcerptReview result={pending.result} busy={busy}
        onSave={()=>void perform(savePageExcerpt)} onClose={()=>{resetTask();setNotice("");setActiveRequest("");}}
        onModelDraft={()=>void perform(optionalPageDraft)}/>}
      {pending?.kind === "app_open" && <AppLaunchReview key={pending.app} app={pending.app} busy={busy}
        onApprove={approval=>void perform(()=>approveApp(approval))}
        onCancel={()=>{resetTask();report("App request dismissed. No app opened.");}}/>}
      {pending?.kind === "profile" && (
        <div className="hush-task-card" aria-label="Profile registration review">
          <h2>{pending.request.registration?"Prepare registration":"Review saved details"}</h2>
          <p>Current reviewed page: {pending.page.snapshot.title||"this form"}. The separate saved-profile scanner determines ordinary eligible fields after unlock, including eligible personal details excluded from general Tasks. Only ordinary eligible text fields can be prepared. Review each known saved value; answer or skip unfamiliar fields. No personal details are invented.</p>
          {pending.request.registration&&<p>Manual handoff: complete any password, OTP, identity verification, CAPTCHA, dropdown or checkbox, payment, agreement and final submission yourself. Hush does not register or submit the form.</p>}
          {onProfileFill?<button className="hush-task-primary" disabled={busy} onClick={()=>void perform(openProfileReview)}>Open saved profile review</button>:<p>Saved-profile review is not available in this edition.</p>}
          <button disabled={busy||!pending.page.snapshot.fields.some(f=>matchField(pending.page.snapshot,f.label)?.id===f.id)} onClick={()=>void perform(async()=>{await ensureTab(pending.page.tabId);beginManualForm(pending.page);})}>Enter exact answers instead</button>
          <button disabled={busy} onClick={()=>{resetTask();report("Profile preview cancelled. Nothing filled.");}}>Cancel</button>
        </div>
      )}
      {pending?.kind === "form_questions" && (
        <div className="hush-task-card" aria-label="Form question review">
          <h2>Review form questions</h2><p>Enter exact known answers; leave unknown or inapplicable fields blank. Exact answers you supplied or explicitly selected are prefilled here, not on the website. No model invents answers. Ambiguous or protected fields must be handled manually. Automatic contextual model-to-field mapping is not connected; use a reviewed draft for wording, or saved profile for facts.</p>
          {pending.fields.map(f=><div className="hush-task-item" key={f.id}><label htmlFor={"hush-answer-"+f.id}>{f.label}{f.blank?"":" (replace existing text only after approval)"}</label><textarea id={"hush-answer-"+f.id} rows={2} maxLength={2000} disabled={busy} value={formAnswers[f.id]||""} onChange={e=>setFormAnswers(old=>({...old,[f.id]:e.target.value}))}/></div>)}
          <button className="hush-task-primary" disabled={busy||!Object.values(formAnswers).some(v=>v.trim())} onClick={()=>void perform(prepareFormAnswers)}>Review exact answers</button>
          {onProfileFill&&<button disabled={busy} onClick={()=>void perform(openProfileReview)}>Review saved profile instead</button>}
          <button disabled={busy} onClick={()=>{resetTask();report("Form question review cancelled. No changes made.");}}>Cancel</button>
        </div>
      )}
      {pending?.kind === "guide" && (
        <div className="hush-task-card" aria-label="Reviewed guide action">
          <h2>Step {pending.next+1} of {pending.steps.length}</h2>
          <p>{pending.preview.description} — check the highlighted target. No model is needed.</p>
          {pending.completed.length>0&&<ol>{pending.completed.map((r,i)=><li key={i}>{r}</li>)}</ol>}
          <button className="hush-task-primary" disabled={busy} onClick={()=>void perform(executeGuide)}>Run reviewed step</button>
          <button disabled={busy} onClick={()=>{const count=pending.completed.length;resetTask();report(count?`Guide cancelled after ${count} verified step(s).`:"Guide cancelled. No step executed.");}}>Cancel</button>
        </div>
      )}
      {pending?.kind==="clarify_field"&&<button disabled={busy} onClick={()=>{resetTask();report("No problem. Nothing changed.");}}>Cancel question</button>}
      {pending?.kind === "fill" && (
        <div className="hush-task-card">
          <h2>Review edits</h2>{pending.manualHandoff&&<p>{pending.manualHandoff.answered} exact answers to apply; {pending.manualHandoff.skipped} eligible fields skipped. Complete remaining questions and final submission manually.</p>}<p>Review the exact replacement text. Hush never clicks Submit or Send, but a website may autosave or react to field edits.</p>
          {pending.mutations.map(m => <div className="hush-task-item" key={m.fieldId}><strong>{pending.page.snapshot.fields.find(f => f.id === m.fieldId)?.label}{pending.page.snapshot.fields.find(f => f.id === m.fieldId)?.blank ? "" : " (replace existing text)"}</strong><pre>{m.value}</pre></div>)}
          <button className="hush-task-primary" disabled={busy} onClick={() => void perform(applyPending)}>Apply reviewed edits</button>
          <button disabled={busy} onClick={() => { resetTask(); report("Preview cancelled. No changes made."); }}>Cancel</button>
        </div>
      )}
      {pending?.kind === "voice_export" && <section className="hush-task-card" aria-label="Spoken export review">
        <h2>Review spoken export</h2><p>{pending.mode==="table"?"Export selected reviewed table as CSV.":"Save bounded visible or selected text."} Review the heard command; no file has been created.</p>
        {pending.mode==="page_text"&&<pre className="hush-task-output">{pending.source}</pre>}
        {pending.mode==="table"&&<p>{pending.page.snapshot.tables.find(t=>t.id===pending.tableId)?.label||"Reviewed table"}</p>}
        <button className="hush-task-primary" disabled={busy} onClick={()=>void perform(approveVoiceExport)}>Save reviewed export</button>
        <button disabled={busy} onClick={()=>{resetTask();report("Export dismissed. No file created.");}}>Cancel</button>
      </section>}
      {pending?.kind === "tables" && (
        <div className="hush-task-card">
          <label htmlFor="hush-table">Choose table</label>
          <select id="hush-table" value={tableId} onChange={e => setTableId(e.target.value)} disabled={busy}>
            {pending.page.snapshot.tables.map(t => <option key={t.id} value={t.id}>{t.label} ({t.rows} rows, {t.columns} columns){t.truncated ? " · bounded" : ""}</option>)}
          </select>
          <button className="hush-task-primary" disabled={!tableId || busy} onClick={() => void perform(() => exportOne(pending.page, tableId))}>Export selected CSV</button>
        </div>
      )}
      {pending?.kind === "provider" && (
        <div className="hush-task-card" aria-label="Provider approval">
          <h2>Approve {pending.engine.routes ? "the provider group" : providerLabel(pending.engine.provider)} for this task?</h2>
          <span className="hush-task-meta">{pending.engine.model} · {pending.engine.local ? "loopback provider" : "external provider (data leaves this PC)"}</span>
          {pending.engine.routes ? <><p>Approve the task-specific routing order. Routine requests prefer the configured small Groq model, NVIDIA Lightning, then Cloudflare; research/planning prefers configured NVIDIA Super. Approve every listed destination. Only temporary network errors or rate limits permit fallback. No paid routing or account upgrades; free-tier account/model setup must be independently verified by the operator.</p><ol>{resolveProviderRoutes(pending.engine.routes, pending.request.instruction).map(r => <li key={r.provider}>{providerLabel(r.provider)} · {r.model}</li>)}</ol></> : <p>Uses the existing AutoML provider configuration. No local model weights. One approved request; provider quotas/charges may apply. No automatic fallback.</p>}
          {!friendlyReviewEdition&&<><label htmlFor="hush-pairing-code">Temporary local pairing code (from engine terminal)</label>
          <input id="hush-pairing-code" type="password" value={pairingCode} onChange={e => setPairingCode(e.target.value)} maxLength={128} autoComplete="off" spellCheck={false} placeholder="Pairing code" disabled={busy} className="hush-task-pairing" />
          <p>The code is used only to pair this popup with the local engine and stays in popup memory.</p></>}
          <strong>Exact task text to send</strong><pre className="hush-task-output">{pending.request.instruction}</pre>
          <strong>Optional page text to send</strong>
          <pre className="hush-task-output">{pending.source || "(no visible page text)"}</pre>
          <p>Only choose page text if you are comfortable sharing the preview with {pending.engine.routes ? "every destination listed above" : providerLabel(pending.engine.provider)}. Passwords or confidential visible information may still be present on a page; it is not guaranteed redacted.</p>
          <button disabled={busy || (!friendlyReviewEdition&&!pairingCode.trim()) || pending.request.mode === "summary" || pending.request.mode === "explain" || pending.request.purpose==="contextual_answer"} onClick={() => void perform(() => approveProvider(false))}>{friendlyReviewEdition?"Send message only":"Approve task only (no page text)"}</button>
          <button className="hush-task-primary" disabled={busy || (!friendlyReviewEdition&&!pairingCode.trim()) || !pending.source.trim()} onClick={() => void perform(() => approveProvider(true))}>{friendlyReviewEdition?"Allow this page context":"Approve task + page text"}</button>
          <button disabled={busy} onClick={() => { resetTask(); report("Approval cancelled. No task or page text sent to the provider."); }}>Cancel provider request</button>
        </div>
      )}
      {pending?.kind === "generated" && (
        <div className="hush-task-card">
          <h2>{pending.purpose==="planning"?"Review proposed plan":isDraft?"Review draft":friendlyReviewEdition?"Hush":"Review result"}</h2>
          <p>Source: {pending.scope==="task"?"Approved task text only; no page source":pending.page.snapshot.title || "reviewed page"}</p>
          {pending.purpose==="planning"&&<p>Unverified plan draft, not an executed deployment or research report.</p>}
          {pending.purpose==="contextual_answer"&&<p>Draft answer from bounded page text. Check the page; missing or unsupported details are not verified.</p>}
          <span className="hush-task-meta">{providerLabel(pending.engine.provider)} · {pending.model} · {pending.timingMs} ms · {pending.method === "extractive_fallback" ? "Source extract fallback" : pending.method.endsWith("extractive") ? "Model-selected source sentences" : pending.engine.mode === "local" ? "Local model draft" : "Approved provider draft"}</span>
          <pre className="hush-task-output">{pending.text}</pre>
          {responseAddon?.(pending.text, busy)}
          {friendly && <button disabled={busy} onClick={()=>{resetTask();setNotice("");}}>Dismiss response</button>}
          {isDraft && pending.page.snapshot.fields.length > 0 && (
            <>
              <p>Website scripts may autosave or react to this edit. Hush will not click Send or Submit.</p>
              <label htmlFor="hush-target">Insert into a text field</label>
              <select id="hush-target" value={target} disabled={busy} onChange={e => setTarget(e.target.value)}>
                <option value="">Choose a field</option>
                {pending.page.snapshot.fields.map(f => <option key={f.id} value={f.id}>{f.label}{f.blank ? "" : " (replace existing text)"}</option>)}
              </select>
              <button className="hush-task-primary" disabled={!target || busy} onClick={() => void perform(applyPending)}>Apply draft (not send)</button>
            </>
          )}
          <div className="hush-task-row">
            <button disabled={busy} onClick={() => void perform(saveGenerated)}>Save file</button>
            <button disabled={busy} onClick={() => void perform(copyGenerated)}>Copy</button>
          </div>
        </div>
      )}
      {lastNavigation&&<div className="hush-task-card" aria-label="Navigation receipt"><h2>Browser tab created</h2><p>Tab #{lastNavigation.tabId}; no document load or source retrieval verified.</p><pre className="hush-task-output">{lastNavigation.requestedUrl}</pre><button disabled={busy} onClick={()=>setLastNavigation(null)}>Dismiss receipt</button></div>}
      {lastExport && <div className="hush-task-card"><h2>Artifact</h2><p><strong>{lastExport.name}</strong></p><p>{lastExport.detail}</p>{friendly && <button disabled={busy} onClick={()=>setLastExport(null)}>Dismiss summary</button>}</div>}
      {lastUndo && <button disabled={busy} onClick={() => void perform(undoLast)}>Undo last edit</button>}
      {entries.length > 0 && <details className="hush-task-log"><summary>Task history</summary>{entries.map((e, i) => <p key={i}><strong>{e.who}:</strong> {e.text}</p>)}</details>}
      </div>}
      {(!compact || expanded) && !design && <footer>No model is required for page actions. Optional lightweight AI: run_lite_actions.bat (provider approval required). Private offline AI: run_actions.bat --model lite (cached weights required). No auto-send, submit, hidden fields, credentials or arbitrary clicks. History stays in this active Hush surface.</footer>}
    </section>
  );
}

export function TaskShell({ legacy, privacyUrl }: { legacy?: ReactNode; privacyUrl?: string }) {
  const [mode, setMode] = useState<"task" | "guide" | "chat" | "legacy">("task");
  const undoBridge = useRef<UndoRef | null>(null);
  const [busy, setBusy] = useState(false);
  return <div className="hush-task-shell hush-dev-shell">
    {privacyUrl && <p style={{margin:"8px 12px 0",fontSize:12}}><a href={privacyUrl} target="_blank" rel="noopener noreferrer" style={{color:"#bde9df",textDecoration:"underline"}}>Privacy notice</a> · Local listening; review data before sharing.</p>}
    <nav aria-label="Hush mode">
      <button disabled={busy} aria-pressed={mode === "task"} onClick={() => setMode("task")}>Tasks</button>
      <button disabled={busy} aria-pressed={mode === "guide"} onClick={() => setMode("guide")}>Guide</button>
      <button disabled={busy} aria-pressed={mode === "chat"} onClick={() => setMode("chat")}>Silent chat</button>
      {legacy != null && <button disabled={busy} aria-pressed={mode === "legacy"} onClick={() => setMode("legacy")}>Suggestions</button>}
    </nav>
    {mode === "task" ? <TaskPanel friendly undoBridge={undoBridge} onBusyChange={setBusy} commandAddon={(setText, disabled) => <VoiceControl onTranscript={setText} disabled={disabled} />} responseAddon={(text, disabled) => <SpeakControl text={text} disabled={disabled} />} /> : mode === "guide" ? <GuidePanel onBusyChange={setBusy} undoBridge={undoBridge} /> : mode === "chat" ? <SilentChat onBusyChange={setBusy} /> : legacy}
  </div>;
}
