// Logic test for packstore.js + background.js with a stubbed chrome API.  node dev/test-store.js
const fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, "..");
const mem = {};
const calls = [];
globalThis.chrome = {
  storage: { local: {
    get: async (keys) => Object.fromEntries(keys.filter((k) => k in mem).map((k) => [k, JSON.parse(JSON.stringify(mem[k]))])),
    set: async (o) => { Object.assign(mem, JSON.parse(JSON.stringify(o))); },
    remove: async () => {},
  } },
  scripting: { executeScript: async (o) => { calls.push(o); } },
  runtime: { onMessage: { addListener: (fn) => { (globalThis.__listeners = globalThis.__listeners || []).push(fn); globalThis.__listener = globalThis.__listeners[0]; } }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } },
  // Arc Sync's listeners in background.js (tab updates, alarms, badge) — registered, unused here.
  tabs: { onUpdated: { addListener() {} } },
  alarms: { create() {}, onAlarm: { addListener() {} } },
  action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
};
globalThis.importScripts = (...files) => files.forEach((f) => (0, eval)(fs.readFileSync(path.join(root, f), "utf8")));
["commitments-engine.js", "packstore.js", "background.js"].forEach((f) => (0, eval)(fs.readFileSync(path.join(root, f), "utf8")));
const S = HACommit.store;
const demo = fs.readFileSync(path.join(__dirname, "demo-pack.json"), "utf8");

(async () => {
  assert.strictEqual(await S.forAccount("ACMEDEMO"), null, "empty store has no pack");
  const bad = await S.save("{not json");
  assert.ok(!bad.ok && bad.errors.length, "invalid JSON rejected");
  const res = await S.save(demo);
  assert.ok(res.ok && res.key === "ACMEDEMO", "saved under account id");
  const hit = await S.forAccount("ACMEDEMO");
  assert.ok(hit && hit.exact && hit.entry.pack.commitments.length === 7);
  assert.strictEqual(await S.forAccount("OTHER"), null, "other account gets nothing");
  const anyPack = JSON.parse(demo); anyPack.engagement.harnessAccountId = "";
  assert.strictEqual((await S.save(JSON.stringify(anyPack))).key, "*");
  const fb = await S.forAccount("OTHER");
  assert.ok(fb && !fb.exact, "account-less pack is the fallback");
  assert.strictEqual(S.accountFromUrl("https://app.harness.io/ng/account/ACMEDEMO/all/home"), "ACMEDEMO");
  assert.strictEqual(S.accountFromUrl("https://app.harness.io/"), "");

  // background: commitments message -> one MAIN-world injection of the engine + panel
  const reply = await new Promise((ok) => { __listener({ type: "ha-commitments", tabId: 7, url: "https://app.harness.io/ng/account/ACMEDEMO/all/home" }, {}, ok); });
  assert.ok(reply.ok);
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(calls[0].files, ["commitments-engine.js", "commitments-ui.js"]);
  assert.strictEqual(calls[0].world, "MAIN");

  // background: pill / popup "hc-open" stores the tab intent and opens the side panel
  const opened = [];
  chrome.sidePanel = { open: async (o) => { opened.push(o); } };
  const r2 = await new Promise((ok) => { __listeners[1]({ type: "hc-open", tab: "discover" }, { tab: { windowId: 3 } }, ok); });
  assert.ok(r2.ok, JSON.stringify(r2));
  assert.deepStrictEqual(opened, [{ windowId: 3 }]);
  assert.strictEqual(mem.haPanelIntent.tab, "discover");

  await S.remove("ACMEDEMO"); await S.remove("*");
  assert.deepStrictEqual(await S.all(), {});
  console.log("store + background: all assertions passed");
})().catch((e) => { console.error(e); process.exit(1); });
