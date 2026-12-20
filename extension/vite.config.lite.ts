import { defineConfig, loadEnv } from "vite";
import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { build as buildScript } from "esbuild";
import manifest from "./manifest.lite.json";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const remoteUrl = env.VITE_HUSH_SIDECAR_URL;
  const connectSrc = remoteUrl ? `ws://127.0.0.1:9137 ${new URL(remoteUrl).origin}` : "ws://127.0.0.1:9137";
  const buildManifest = { ...manifest, content_security_policy: { extension_pages: `script-src 'self'; object-src 'none'; connect-src ${connectSrc}` } };
  return {
  plugins: [
    react(),
    crx({ manifest: buildManifest }),
    {
      name: "hush-content-script",
      closeBundle: () => buildScript({
        entryPoints: ["src/content-script.ts"],
        bundle: true,
        outfile: "dist/src/content-script.js",
        format: "iife",
        target: "chrome114",
      }),
    },
  ],
  build: { outDir: "dist-lite", minify: "esbuild", cssCodeSplit: false },
  };
});

