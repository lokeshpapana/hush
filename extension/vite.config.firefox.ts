import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { build as buildScript } from "esbuild";
import manifest from "./manifest.firefox.json";

export default defineConfig({
  plugins: [
    react(),
    crx({ manifest }),
    {
      name: "hush-content-script",
      closeBundle: () => buildScript({
        entryPoints: ["src/content-script.ts"],
        bundle: true,
        outfile: "dist-firefox/src/content-script.js",
        format: "iife",
        target: "firefox128",
      }),
    },
  ],
  build: { outDir: "dist-firefox", minify: "esbuild", cssCodeSplit: false },
});
