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
console.log("Hush task planner: 14 assertions passed (bounded actions, ambiguity and unsupported action refusal).");
