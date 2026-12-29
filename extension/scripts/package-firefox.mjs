import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

// Chromium's generated worker loader is an ES module; Firefox uses an
// event page instead. Keep the compiled popup and bounded activeTab scope.
for (const [source, target, id] of [
  ["dist-lite", "dist-firefox-lite", "hush-lite@github.com"],
  ["dist", "dist-firefox", "hush-full@github.com"],
]) {
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target);
  cpSync(source, target, { recursive: true });
  const path = join(target, "manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const worker = manifest.background.service_worker;
  if (worker !== "service-worker-loader.js") throw new Error("Unexpected background loader");
  manifest.background = { page: "background.html" };
  manifest.browser_specific_settings = { gecko: { id, strict_min_version: "109.0" } };
  writeFileSync(join(target, "background.html"), '<!doctype html><meta charset="utf-8"><script type="module" src="service-worker-loader.js"></script>');
  writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n");
  console.log("Built", target);
}
