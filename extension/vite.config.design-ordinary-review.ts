import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { build as buildScript } from "esbuild";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import manifest from "./manifest.design-ordinary-review.json";

// Additive 1.1 store target; the approved 1.0 build remains separately reproducible.
export default defineConfig({
  plugins: [react(), crx({ manifest }), {
    name: "hush-content-script",
    closeBundle: async () => {
      await buildScript({
      entryPoints: ["src/content-script.store-next.ts"], bundle: true,
      outfile: "dist-design-ordinary-review/src/content-script.js", format: "iife", target: "chrome114", define:{__HUSH_TEXT_ONLY__:"false",__HUSH_DESIGN_REVIEW__:"true",__HUSH_TOPBAR_DEV__:"true"},
      });
      await mkdir("dist-design-ordinary-review/src/topbar.control",{recursive:true});
      await buildScript({entryPoints:["src/topbar.control/text-main.tsx"],bundle:true,outfile:"dist-design-ordinary-review/src/topbar.control/main.js",format:"esm",target:"chrome114",minify:true,plugins:[{name:"omit-all-voice",setup(build){build.onResolve({filter:/(?:VoiceControl|SpeakControl)$/},()=>({path:"text-no-audio",namespace:"text-only"}));build.onLoad({filter:/.*/,namespace:"text-only"},()=>({contents:"export function VoiceControl(){return null} export function SpeakControl(){return null}",loader:"js"}));}}],define:{__HUSH_FRIENDLY_REVIEW__:"true",__HUSH_TOPBAR_DEV__:"true",__HUSH_GROQ_REVIEW_PREVIEW__:"true",__HUSH_DEV_PROVIDER_GROUP__:"true",__HUSH_LOCAL_WHISPER_COMPANION__:"false",__HUSH_TEXT_ONLY__:"false",__HUSH_DESIGN_REVIEW__:"true","process.env.NODE_ENV":'"production"'}});
      await mkdir("dist-design-ordinary-review/src/mic-permission",{recursive:true});
      await buildScript({entryPoints:["src/mic-permission/main.ts"],bundle:true,outfile:"dist-design-ordinary-review/src/mic-permission/main.js",format:"esm",target:"chrome114",define:{__HUSH_DESIGN_REVIEW__:"true"}});
      const micHtml=(await readFile("src/mic-permission/index.html","utf8")).replace("then pair and start local model listening again","then click the microphone icon");
      await writeFile("dist-design-ordinary-review/src/mic-permission/index.html",micHtml);
      const html=(await readFile("src/topbar.control/index.html","utf8")).replace('src="./main.tsx"','src="./main.js"').replace("</head>",'<link rel="stylesheet" href="./main.css"></head>');
      await writeFile("dist-design-ordinary-review/src/topbar.control/index.html",html);
    },
  }],
  define: { __HUSH_FRIENDLY_REVIEW__: "true",__HUSH_TOPBAR_DEV__: "true", __HUSH_GROQ_REVIEW_PREVIEW__: "true", __HUSH_DEV_PROVIDER_GROUP__: "true", __HUSH_LOCAL_WHISPER_COMPANION__: "false",__HUSH_TEXT_ONLY__: "false",__HUSH_DESIGN_REVIEW__: "true" },
  build: { outDir: "dist-design-ordinary-review", minify: "esbuild", cssCodeSplit: false },
});
