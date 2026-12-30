import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { build as buildScript } from "esbuild";
import manifest from "./manifest.store-next.json";

// Additive 1.1 store target; the approved 1.0 build remains separately reproducible.
export default defineConfig({
  plugins: [react(), crx({ manifest }), {
    name: "hush-content-script",
    closeBundle: () => buildScript({
      entryPoints: ["src/content-script.store-next.ts"], bundle: true,
      outfile: "dist-edge-store-next/src/content-script.js", format: "iife", target: "chrome114",
    }),
  }],
  define: { __HUSH_DEV_PROVIDER_GROUP__: "true", __HUSH_LOCAL_WHISPER_COMPANION__: "true" },
  build: { outDir: "dist-edge-store-next", minify: "esbuild", cssCodeSplit: false },
});
