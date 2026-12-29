import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

for (const dir of ["dist", "dist-lite", ...["dist-firefox", "dist-firefox-lite", "dist-edge-store-lite"].filter(dir => existsSync(join(dir, "manifest.json")))]) {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  for (const path of [
    manifest.background.service_worker || manifest.background.page,
    ...(manifest.background.page ? ["service-worker-loader.js"] : []),
    manifest.action.default_popup,
    "src/content-script.js",
    ...Object.values(manifest.icons),
  ]) {
    assert.ok(existsSync(join(dir, path)), `${dir}: missing ${path}`);
  }
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting"]);
  assert.deepEqual(manifest.host_permissions, []);
  if (dir.includes("firefox")) {
    assert.ok(!manifest.background.service_worker);
    assert.ok(manifest.browser_specific_settings.gecko.id);
    assert.ok(readFileSync(join(dir, "background.html"), "utf8").includes('type="module"'));
  }
  if (dir === "dist-edge-store-lite") {
    assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self'; object-src 'none'; connect-src ws://127.0.0.1:9138");
    assert.deepEqual(Object.values(manifest.icons), ["icons/store-16.png","icons/store-48.png","icons/store-128.png"]);
  }
  const script = readFileSync(join(dir, "src/content-script.js"), "utf8");
  assert.ok(script.includes("HUSH_TASK_SCAN"), `${dir}: missing task handler`);
  if (dir === "dist-edge-store-lite") {
    assert.ok(!script.includes("HUSH_EXTRACT") && !script.includes("HUSH_AUTOFILL"), "Legacy handlers must not be included in proposed store package.");
  } else assert.ok(script.includes("HUSH_EXTRACT"), `${dir}: missing legacy extraction handler`);
}
console.log("Chromium and any generated Firefox build asset checks passed");
