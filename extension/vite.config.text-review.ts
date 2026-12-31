import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { build as buildScript } from "esbuild";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import manifest from "./manifest.text-review.json";

// Additive 1.1 store target; the approved 1.0 build remains separately reproducible.
export default defineConfig({
  plugins: [react(), crx({ manifest }), {
    name: "hush-content-script",
    closeBundle: async () => {
      await buildScript({
      entryPoints: ["src/content-script.store-next.ts"], bundle: true,
      outfile: "dist-text-review/src/content-script.js", format: "iife", target: "chrome114", define:{__HUSH_TEXT_ONLY__:"true"},
      });
      await mkdir("dist-text-review/src/topbar.control",{recursive:true});
      await buildScript({entryPoints:["src/topbar.control/text-main.tsx"],bundle:true,outfile:"dist-text-review/src/topbar.control/main.js",format:"esm",target:"chrome114",minify:true,plugins:[{name:"omit-all-voice",setup(build){build.onResolve({filter:/(?:VoiceControl|SpeakControl|DesignShell)$/},()=>({path:"text-no-audio",namespace:"text-only"}));build.onLoad({filter:/.*/,namespace:"text-only"},()=>({contents:"export function VoiceControl(){return null} export function SpeakControl(){return null} export function DesignShell(){return null}",loader:"js"}));}}],define:{__HUSH_FRIENDLY_REVIEW__:"true",__HUSH_TOPBAR_DEV__:"false",__HUSH_GROQ_REVIEW_PREVIEW__:"false",__HUSH_DEV_PROVIDER_GROUP__:"true",__HUSH_LOCAL_WHISPER_COMPANION__:"false",__HUSH_TEXT_ONLY__:"true","process.env.NODE_ENV":'"production"'}});
      const html=(await readFile("src/topbar.control/index.html","utf8")).replace('src="./main.tsx"','src="./main.js"').replace("</head>",'<link rel="stylesheet" href="./main.css"></head>');
      await writeFile("dist-text-review/src/topbar.control/index.html",html);
    },
  }],
  define: { __HUSH_FRIENDLY_REVIEW__: "true",__HUSH_TOPBAR_DEV__: "false", __HUSH_GROQ_REVIEW_PREVIEW__: "false", __HUSH_DEV_PROVIDER_GROUP__: "true", __HUSH_LOCAL_WHISPER_COMPANION__: "false",__HUSH_TEXT_ONLY__: "true" },
  build: { outDir: "dist-text-review", minify: "esbuild", cssCodeSplit: false },
});
