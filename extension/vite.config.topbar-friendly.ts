import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { build as buildScript } from "esbuild";
import {copyFile, mkdir, readFile, writeFile} from "node:fs/promises";
import manifest from "./manifest.topbar-friendly.json";

// Additive 1.1 store target; the approved 1.0 build remains separately reproducible.
export default defineConfig({
  plugins: [react(), crx({ manifest }), {
    name: "hush-content-script",
    closeBundle: async () => {
      await buildScript({
      entryPoints: ["src/content-script.store-next.ts"], bundle: true,
      outfile: "dist-topbar-friendly/src/content-script.js", format: "iife", target: "chrome114",
      });
      await mkdir("dist-topbar-friendly/src/topbar.control",{recursive:true});
      await buildScript({entryPoints:["src/topbar.control/main.tsx"],bundle:true,outfile:"dist-topbar-friendly/src/topbar.control/main.js",format:"esm",target:"chrome114",minify:true,define:{__HUSH_FRIENDLY_REVIEW__:"true",__HUSH_TOPBAR_DEV__:"false",__HUSH_GROQ_REVIEW_PREVIEW__:"false",__HUSH_DEV_PROVIDER_GROUP__:"true",__HUSH_LOCAL_WHISPER_COMPANION__:"true","process.env.NODE_ENV":'"production"'}});
      const html=(await readFile("src/topbar.control/index.html","utf8")).replace('src="./main.tsx"','src="./main.js"').replace("</head>",'<link rel="stylesheet" href="./main.css"></head>');
      await writeFile("dist-topbar-friendly/src/topbar.control/index.html",html);
      await mkdir("dist-topbar-friendly/src/mic-permission",{recursive:true});
      await copyFile("src/mic-permission/index.html","dist-topbar-friendly/src/mic-permission/index.html");
      await buildScript({entryPoints:["src/mic-permission/main.ts"], bundle:true, outfile:"dist-topbar-friendly/src/mic-permission/main.js",format:"esm",target:"chrome114"});
    },
  }],
  define: { __HUSH_FRIENDLY_REVIEW__: "true",__HUSH_TOPBAR_DEV__: "false", __HUSH_GROQ_REVIEW_PREVIEW__: "false", __HUSH_DEV_PROVIDER_GROUP__: "true", __HUSH_LOCAL_WHISPER_COMPANION__: "true" },
  build: { outDir: "dist-topbar-friendly", minify: "esbuild", cssCodeSplit: false },
});
