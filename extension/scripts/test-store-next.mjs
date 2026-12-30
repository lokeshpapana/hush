// Render actual React components without a browser; not physical speech acceptance.
import assert from "node:assert/strict";
import {build} from "esbuild";
import {createRequire} from "node:module";
const {outputFiles}=await build({
  stdin:{contents:`
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {TaskShell} from "./src/task/TaskPanel";
import {CompactShell} from "./src/task/CompactShell";
import {SilentChat} from "./src/task/SilentChat";
export const store = () => renderToStaticMarkup(React.createElement(TaskShell,{privacyUrl:"https://fixture.invalid/privacy"}));
export const compact = () => renderToStaticMarkup(React.createElement(CompactShell,{privacyUrl:"https://fixture.invalid/privacy"}));
export const silent = () => renderToStaticMarkup(React.createElement(SilentChat));`,resolveDir:process.cwd(),loader:"tsx"},
  bundle:true,write:false,platform:"node",format:"cjs",loader:{".css":"empty"},define:{__HUSH_DEV_PROVIDER_GROUP__:"true"}
});
globalThis.chrome={};
const module={exports:{}};
new Function("require","module","exports",outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
const store=module.exports.store(), silent=module.exports.silent();
assert(store.includes("Start listening session"));
assert(store.includes("Privacy notice"));
assert(store.includes("Silent chat"));
assert(store.includes("Guide"));
assert(!store.includes(">Suggestions<"));
assert(store.includes("Transcript / typed task"));
assert(silent.includes("Chat without actions"));
assert(!silent.includes("Start listening session"));
assert(!silent.includes("Dictate one task"));
assert(!silent.includes("Read aloud"));
assert(!silent.includes("Apply reviewed edits"));
console.log("Store 1.1 React render: voice-first Tasks, Guide, text-only Silent Chat, privacy link, no legacy Suggestions.");

const compact=module.exports.compact();
assert(compact.includes('aria-label="Hush controls"'));
assert(compact.includes('aria-label="Start listening session"'));
assert(compact.includes('aria-label="Settings"'));
assert(compact.includes('aria-label="Type a task"'));
assert(compact.includes('Silent'));
assert(!compact.includes('hush-task-command'),"no large command form until requested");
assert(!compact.includes('YOUR BROWSER WORKSPACE'));
assert(!compact.includes('Let’s get things done.'));
assert(!compact.includes('hush-task-chips'));
assert(!compact.includes('>Suggestions<'));
console.log("Compact store render: one control bar; text/guide/settings details only on demand.");
