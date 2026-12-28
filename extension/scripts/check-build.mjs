import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

for (const dir of ["dist", "dist-lite"]) {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  for (const path of [
    manifest.background.service_worker,
    manifest.action.default_popup,
    "src/content-script.js",
    ...Object.values(manifest.icons),
  ]) {
    assert.ok(existsSync(join(dir, path)), `${dir}: missing ${path}`);
  }
  const script = readFileSync(join(dir, "src/content-script.js"), "utf8");
  assert.ok(script.includes("HUSH_EXTRACT"), `${dir}: missing extraction handler`);
}
console.log("Full and Lite build asset checks passed");
