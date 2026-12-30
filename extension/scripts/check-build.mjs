import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

for (const dir of ["dist", "dist-lite", ...["dist-firefox", "dist-firefox-lite", "dist-edge-store-lite", "dist-edge-store-next"].filter(dir => existsSync(join(dir, "manifest.json")))]) {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  for (const path of [
    manifest.background.service_worker || manifest.background.page,
    ...(manifest.background.page ? ["service-worker-loader.js"] : []),
    manifest.side_panel?.default_path || manifest.action.default_popup,
    "src/content-script.js",
    ...Object.values(manifest.icons),
  ]) {
    assert.ok(existsSync(join(dir, path)), `${dir}: missing ${path}`);
  }
  if (dir === "dist-edge-store-next") {
    assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "sidePanel"]);
    assert.equal(manifest.side_panel?.default_path, "src/popup.store-next/index.html");
    assert.equal(manifest.action.default_popup, undefined);
    assert.deepEqual(manifest.optional_host_permissions, ["http://127.0.0.1/*"]);
    assert.ok(existsSync(join(dir,"src/mic-permission/index.html")));
    const helper=readFileSync(join(dir,"src/mic-permission/main.js"),"utf8");
    assert.ok(helper.includes("getUserMedia")&&!helper.includes("fetch(")&&!helper.includes("WebSocket"));
  } else {assert.deepEqual(manifest.permissions, ["activeTab", "scripting"]);assert.deepEqual(manifest.optional_host_permissions||[],[]);}
  assert.deepEqual(manifest.host_permissions, []);
  if (dir.includes("firefox")) {
    assert.ok(!manifest.background.service_worker);
    assert.ok(manifest.browser_specific_settings.gecko.id);
    assert.ok(readFileSync(join(dir, "background.html"), "utf8").includes('type="module"'));
  }
  if (dir.startsWith("dist-edge-store-")) {
    assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self'; object-src 'none'; connect-src ws://127.0.0.1:9138"+(dir==="dist-edge-store-next"?" http://127.0.0.1:8878":""));
    assert.deepEqual(Object.values(manifest.icons), ["icons/store-16.png","icons/store-48.png","icons/store-128.png"]);
  }
  const script = readFileSync(join(dir, "src/content-script.js"), "utf8");
  assert.ok(script.includes("HUSH_TASK_SCAN"), `${dir}: missing task handler`);
  if (dir.startsWith("dist-edge-store-")) {
    assert.ok(!script.includes("HUSH_EXTRACT") && !script.includes("HUSH_AUTOFILL"), "Legacy handlers must not be included in proposed store package.");
    if (dir === "dist-edge-store-next") {
      assert.equal(manifest.version,"1.1.0");
      assert.ok(script.includes("HUSH_GUIDE_PREVIEW") && script.includes("HUSH_GUIDE_EXECUTE"));
    } else assert.ok(!script.includes("HUSH_GUIDE_PREVIEW"));
  } else assert.ok(script.includes("HUSH_EXTRACT"), `${dir}: missing legacy extraction handler`);
}
console.log("Chromium and any generated Firefox build asset checks passed");
