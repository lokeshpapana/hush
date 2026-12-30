import assert from "node:assert/strict";
import { build } from "esbuild";
const result = await build({ entryPoints: ["src/task/planner.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const { planTask, resolveAssignments } = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
const snapshot = { id: "s", title: "Fixture", fields: [
  { id: "first", label: "Feedback", kind: "textarea", blank: true },
  { id: "second", label: "Subject", kind: "text", blank: false },
  { id: "a", label: "Notes", kind: "textarea", blank: true },
  { id: "b", label: "Notes", kind: "textarea", blank: true }
], tables: [], pageText: "", selectedText: "" };
const plan = planTask('Can you fill "Feedback" with "Useful workshop"; set Subject to Next steps');
assert.equal(plan.kind, "fill");
assert.deepEqual(resolveAssignments(snapshot, plan.assignments).mutations, [
  { fieldId: "first", value: "Useful workshop" }, { fieldId: "second", value: "Next steps" }
]);
assert.ok(resolveAssignments(snapshot, [{ label: "Notes", value: "ambiguous" }]).error);
assert.ok(resolveAssignments(snapshot, [{ label: "Password", value: "blocked" }]).error);
assert.ok(resolveAssignments(snapshot, [{ label: "Feedback", value: "a" }, { label: "Feedback", value: "b" }]).error);
assert.equal(planTask("Submit the form").kind, "unknown");
assert.equal(planTask("Can you send this now").kind, "unknown");
assert.equal(planTask("Delete all data").kind, "unknown");
assert.equal(planTask("Do everything").kind, "unknown");
assert.deepEqual(planTask("Export table 2"), { kind: "table", choice: 2 });
assert.equal(planTask("Save page text").kind, "page_text");
assert.equal(planTask("Draft a reply saying yes").mode, "draft_reply");
assert.equal(planTask("Summarize this page and save it").saveRequested, true);
assert.deepEqual(planTask("Undo"), { kind: "control", name: "undo" });
assert.deepEqual(planTask("Draft a reply saying I can attend at 3 PM and save it"), { kind: "model", mode: "draft_reply", instruction: "Draft a reply saying I can attend at 3 PM", saveRequested: true });
assert.deepEqual(planTask("Write a reminder as a text file"), { kind: "model", mode: "draft_text", instruction: "Write a reminder", saveRequested: true });
assert.deepEqual(planTask("What is the return policy? Then download the answer."), { kind: "model", mode: "answer", instruction: "What is the return policy?", saveRequested: true,purpose:"contextual_answer" });
assert.deepEqual(planTask("Explain how to save a document"), { kind: "model", mode: "answer", instruction: "Explain how to save a document", saveRequested: false,scope:"task" });
assert.deepEqual(planTask("Explain how to export a table and save it"), { kind: "model", mode: "answer", instruction: "Explain how to export a table", saveRequested: true,scope:"task" });
assert.deepEqual(planTask("Draft a reply saying I will save it"), { kind: "model", mode: "draft_reply", instruction: "Draft a reply saying I will save it", saveRequested: false });
assert.deepEqual(planTask("Summarize the export policy"), { kind: "model", mode: "summary", instruction: "Summarize the export policy", saveRequested: false });
assert.deepEqual(planTask("Summarize this page and save it"), { kind: "model", mode: "summary", instruction: "Summarize this page", saveRequested: true });
assert.deepEqual(planTask("Explain how to save a page as a text file"), { kind: "model", mode: "answer", instruction: "Explain how to save a page as a text file", saveRequested: false,scope:"task" });
assert.deepEqual(planTask("Explain archive formats as a downloadable text file"), { kind: "model", mode: "answer", instruction: "Explain archive formats", saveRequested: true,scope:"task" });
console.log("Hush task planner: 24 assertions passed (bounded actions, explicit file requests, task-only generic explanations, ambiguity and unsupported action refusal).");

const unicodeSnapshot={...snapshot, fields:[{id:"hindi",label:"प्रतिक्रिया",kind:"text",blank:true},{id:"tamil",label:"கருத்து",kind:"text",blank:true},{id:"symbols",label:"***",kind:"text",blank:true},{id:"separator",label:"Reply to visitor",kind:"text",blank:true},{id:"equals",label:"A=B",kind:"text",blank:true}]};
assert.deepEqual(resolveAssignments(unicodeSnapshot,planTask("Fill प्रतिक्रिया with नमस्ते").assignments).mutations,[{fieldId:"hindi",value:"नमस्ते"}]);
assert.ok(resolveAssignments(unicodeSnapshot,[{label:"!!!",value:"no"}]).error);
assert.deepEqual(resolveAssignments(unicodeSnapshot,planTask('Fill "Reply to visitor" with Hello').assignments).mutations,[{fieldId:"separator",value:"Hello"}]);
assert.deepEqual(resolveAssignments(unicodeSnapshot,planTask('Fill "A=B" with Hello').assignments).mutations,[{fieldId:"equals",value:"Hello"}]);
console.log("Unicode label and quoted separator regressions passed (4 assertions).");

const boundary="a".repeat(1999)+"😀";
assert.deepEqual(resolveAssignments(snapshot,[{label:"Feedback",value:boundary}]).mutations,[{fieldId:"first",value:boundary}]);
assert.ok(resolveAssignments(snapshot,[{label:"Feedback",value:boundary+"b"}]).error);
const prefix="Fill Feedback with ";
const command=prefix+"a".repeat(1999-prefix.length)+"😀";
assert.equal(planTask(command).kind,"fill");
assert.equal(planTask(command+"b").kind,"unknown");
console.log("Unicode command and reviewed-value cap regressions passed.");
