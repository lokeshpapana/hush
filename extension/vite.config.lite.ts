import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { build as buildScript } from "esbuild";
import manifest from "./manifest.lite.json";

export default defineConfig({
  define: { __HUSH_FRIENDLY_REVIEW__: "false", __HUSH_GROQ_REVIEW_PREVIEW__: "false" },
  plugins: [
    react(),
    crx({ manifest }),
    {
      name: "hush-content-script",
      closeBundle: () => buildScript({
        entryPoints: ["src/content-script.ts"],
        bundle: true,
        outfile: "dist-lite/src/content-script.js",
        format: "iife",
        target: "chrome114",
      }),
    },
  ],
  build: { outDir: "dist-lite", minify: "esbuild", cssCodeSplit: false },
});