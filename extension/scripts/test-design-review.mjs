import assert from "node:assert/strict";
import {build} from "esbuild";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {createRequire} from "node:module";
const dir=await mkdtemp(join(process.cwd(),".design-ui-test-"));
try{
  const entry=join(dir,"render.cjs");
  await build({stdin:{contents:`import React from "react";import {renderToStaticMarkup} from "react-dom/server";import {DesignShell} from "./src/task/DesignShell";export {needsDesignOutput} from "./src/task/designOutput";export const render=()=>renderToStaticMarkup(React.createElement(DesignShell,{privacyUrl:"https://example.invalid/privacy",onClose:()=>{}}));`,resolveDir:process.cwd(),loader:"tsx"},bundle:true,platform:"node",format:"cjs",outfile:entry,loader:{".css":"empty"},define:{__HUSH_FRIENDLY_REVIEW__:"true",__HUSH_TEXT_ONLY__:"false",__HUSH_DESIGN_REVIEW__:"true",__HUSH_GROQ_REVIEW_PREVIEW__:"true","process.env.NODE_ENV":'"production"'}});
  globalThis.chrome={runtime:{id:"a".repeat(32)}};
  const {render,needsDesignOutput}=createRequire(import.meta.url)(entry);
  const html=render();
  assert(html.includes("What would you like to do?"));
  for(const label of ["Settings","Click to speak","Send command","Cancel and close Hush"])assert(html.includes('aria-label="'+label+'"'));
  assert(!html.includes('class="hush-design-output"'),"idle output must be absent");
  assert(!html.includes("Speech to text")&&!html.includes("Listening…"));
  assert(!needsDesignOutput(false,"",null,null,null,false));
  for(const args of [[true,"",null,null,null,false],[false,"Ready",null,null,null,false],[false,"",{kind:"fill"},null,null,false],[false,"",null,{name:"file"},null,false],[false,"",null,null,{tabId:1},false],[false,"",null,null,null,true]])assert(needsDesignOutput(...args));
  const manifest=JSON.parse(await readFile("dist-design-review/manifest.json","utf8"));
  assert.deepEqual(manifest.permissions,["activeTab","scripting"]);assert.deepEqual(manifest.host_permissions,[]);assert(!manifest.web_accessible_resources);
  const css=await readFile("dist-design-review/src/topbar.control/main.css","utf8");
  assert(css.includes(".hush-design-output")&&css.includes("backdrop-filter:blur(20px)"));
  const js=await readFile("dist-design-review/src/topbar.control/main.js","utf8");
  assert(js.includes("getUserMedia")&&js.includes("whisper-large-v3-turbo")&&js.includes("Close output panel"));
  const content=await readFile("dist-design-review/src/content-script.js","utf8");assert(content.includes("HUSH_TASK_POINT")&&content.includes("HUSH_TASK_CURSOR_CLEAR"));
  const textOnly=await readFile("dist-text-review/src/topbar.control/main.js","utf8");
  for(const banned of ["getUserMedia","SpeechRecognition","speechSynthesis","MediaRecorder","/stt/start","127.0.0.1:8879"])assert(!textOnly.includes(banned),"original text-only bundle leaked "+banned);
  console.log("PASS idle actual server-rendered React command bar (icons, input, close), all six output visibility states, private fixture build permissions, cursor wiring, click-only model capture, previous text-only artifact remains microphone-free. Not a live browser test.");
}finally{await rm(dir,{recursive:true,force:true});}
