import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { build as buildScript } from "esbuild";
import manifest from "./manifest.store.json";

// Additive proposed store-specific target. Existing Full and Lite are unchanged.
export default defineConfig({
  plugins: [react(), crx({ manifest }), {
    name: "hush-content-script",
    closeBundle: () => buildScript({
      entryPoints: ["src/content-script.store.ts"], bundle: true,
      outfile: "dist-edge-store-lite/src/content-script.js", format: "iife", target: "chrome114",
    }),
  }],
  define: { __HUSH_FRIENDLY_REVIEW__: "false", __HUSH_GROQ_REVIEW_PREVIEW__: "false", __HUSH_DEV_PROVIDER_GROUP__: "false" },
  build: { outDir: "dist-edge-store-lite", minify: "esbuild", cssCodeSplit: false },
});
