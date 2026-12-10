// Arc on Google Apps Script: URL recognition, envelope mapping, permission patterns and the Arc tab
// link, run against the REAL arc/arc-gas.js, arc-origin.js and background.js with a fake chrome and
// a fake fetch (no network).  node dev/test-gas-transport.js
const fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, "..");
const load = (f) => (0, eval)(fs.readFileSync(path.join(root, f), "utf8"));

const STAGE = "https://script.google.com/a/macros/harness.io/s/AKfycbzT_CCRJZxfYzJMT4fjF4UC-fykk5mQOQqcPQS7oPCj/dev";
const PROD = "https://script.google.com/macros/s/AKfycbProdDeploymentId_123-abc/exec";

const mem = {};
const tabCalls = [];
let tabsOpen = [];
let fetchImpl = null;
const fetches = [];
globalThis.chrome = {
  storage: { local: {
    get: async (keys) => Object.fromEntries(keys.filter((k) => k in mem).map((k) => [k, JSON.parse(JSON.stringify(mem[k]))])),
    set: async (o) => { Object.assign(mem, JSON.parse(JSON.stringify(o))); },
    remove: async () => {},
  } },
  scripting: { executeScript: async () => {} },
  runtime: { getManifest: () => ({ version: "6.8.0" }), onMessage: { addListener: (fn) => { (globalThis.__listeners = globalThis.__listeners || []).push(fn); } }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } },
  tabs: {
    onUpdated: { addListener() {} },
    query: async (q) => { tabCalls.push({ query: q }); return tabsOpen; },
    update: async (id, o) => { tabCalls.push({ update: id, url: o.url }); },
    create: async (o) => { tabCalls.push({ create: o.url }); },
  },
  windows: { update: async () => {} },
  alarms: { create() {}, onAlarm: { addListener() {} } },
  action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
};
globalThis.fetch = async (url, init) => { fetches.push({ url, init }); return fetchImpl(url, init); };
globalThis.importScripts = (...files) => files.forEach(load);
load("arc/arc-gas.js");
load("arc-origin.js");
load("background.js");
const G = globalThis.ArcGas, O = globalThis.ArcOrigin;

const res = (status, text, url) => ({ status, ok: status >= 200 && status < 300, url: url || "https://script.googleusercontent.com/macros/echo?user_content_key=x", text: async () => text });
const send = (msg) => new Promise((ok) => { for (const fn of __listeners) if (fn(msg, {}, ok) === true) return; ok(undefined); });

(async () => {
  // ---- URL recognition / normalization
  assert.strictEqual(G.parse(STAGE), STAGE, "workspace /a/macros/<domain>/s/<id>/dev form");
  assert.strictEqual(G.parse(PROD), PROD, "/macros/s/<id>/exec form");
  assert.strictEqual(G.parse(STAGE + "?e=abc&p=account-sync#/x"), STAGE, "query and hash stripped");
  assert.strictEqual(G.parse(PROD + "/"), PROD, "trailing slash stripped");
  assert.strictEqual(G.parse("  " + PROD + "  "), PROD, "trimmed");
  assert.strictEqual(G.parse("http://script.google.com/macros/s/X/exec"), null, "http rejected");
  assert.strictEqual(G.parse("https://script.google.com/macros/s/X/edit"), null, "editor URL is not a web app");
  assert.strictEqual(G.parse("https://script.google.com/home/projects/X"), null);
  assert.strictEqual(G.parse("https://evil.example.com/macros/s/X/exec"), null, "other hosts rejected");
  assert.strictEqual(G.parse("https://script.google.com.evil.com/macros/s/X/exec"), null);
  assert.strictEqual(G.parse("not a url"), null);
  assert.ok(G.isDev(STAGE) && !G.isDev(PROD));
  assert.strictEqual(normalizeArcUrl(STAGE + "?x=1"), STAGE, "background keeps the full web app path");
  assert.strictEqual(normalizeArcUrl("https://arc.example.com/some/path?q=1"), "https://arc.example.com", "non-GAS still normalizes to origin");
  assert.strictEqual(normalizeArcUrl("http://localhost:3000/"), "http://localhost:3000");
  assert.strictEqual(normalizeArcUrl("ftp://x"), null);
  assert.strictEqual(O.normalize(PROD + "#frag"), PROD, "options/popup share the same logic");
  assert.strictEqual(O.normalize("https://arc.example.com/a/b"), "https://arc.example.com");
  assert.ok(O.isGas(STAGE) && !O.isGas("https://arc.example.com"));

  // ---- permission patterns
  assert.ok(O.needsGrant(STAGE));
  assert.deepStrictEqual(O.patterns(STAGE), ["https://script.google.com/*", "https://script.googleusercontent.com/*"]);
  assert.deepStrictEqual(O.patterns("https://arc.example.com/x"), ["https://arc.example.com/*"]);
  assert.strictEqual(O.pattern("https://arc.example.com/x"), "https://arc.example.com/*", "single pattern unchanged");
  const asked = [];
  const perms = { request: (o) => { asked.push(o); return Promise.resolve(true); }, contains: (o) => { asked.push(o); return Promise.resolve(false); } };
  const pending = O.request(perms, PROD);
  assert.deepStrictEqual(asked[0], { origins: ["https://script.google.com/*", "https://script.googleusercontent.com/*"] }, "requested synchronously, both hosts");
  assert.strictEqual(await pending, true);
  assert.strictEqual(await O.has(perms, PROD), false);
  assert.deepStrictEqual(asked[1].origins.length, 2);
  assert.strictEqual(await O.request(perms, "http://localhost:3000"), true);
  assert.strictEqual(asked.length, 2, "local Arc asks for nothing");

  // ---- envelope mapping (pure)
  assert.deepStrictEqual(G.mapResponse("", 200, JSON.stringify({ bridge: "v1", status: 200, data: { version: "1.2.3" } })), { ok: true, status: 200, data: { version: "1.2.3" } });
  assert.deepStrictEqual(G.mapResponse("", 200, JSON.stringify({ bridge: "v1", status: 204 })), { ok: true, status: 204, data: null });
  const conflict = { statusMessage: "Linked to another engagement", linkedEngagementId: "e2" };
  assert.deepStrictEqual(G.mapResponse("", 200, JSON.stringify({ bridge: "v1", status: 409, data: conflict })), { ok: false, status: 409, error: "Linked to another engagement", data: conflict });
  assert.deepStrictEqual(G.mapResponse("", 200, JSON.stringify({ bridge: "v1", status: 403, data: { message: "Writes are off" } })).error, "Writes are off");
  assert.deepStrictEqual(G.mapResponse("", 200, JSON.stringify({ bridge: "v1", status: 500, data: "boom" })), { ok: false, status: 500, error: "Arc returned HTTP 500", data: null });
  assert.strictEqual(G.mapResponse("https://accounts.google.com/v3/signin/identifier?continue=x", 200, "<html>…</html>").error, G.SIGN_IN, "redirected to Google sign-in");
  assert.strictEqual(G.mapResponse("https://script.google.com/a/macros/harness.io/s/X/dev", 200, "<!DOCTYPE html><html><head><title>Sign in - Google Accounts</title></head></html>").error, G.SIGN_IN, "sign-in HTML on script.google.com");
  assert.strictEqual(G.mapResponse("", 200, JSON.stringify({ ok: true, hello: "world" })).error, G.NO_BRIDGE, "doPost without the bridge");
  assert.strictEqual(G.mapResponse("", 200, "<html><body>Script function not found: doPost</body></html>").error, G.NO_BRIDGE);
  assert.strictEqual(G.mapResponse("", 200, JSON.stringify({ bridge: "v2", status: 200 })).error, G.NO_BRIDGE);

  // ---- background arcFetch over GAS (fake fetch)
  mem.arcUrl = STAGE; mem.arcToken = "secret-bridge-token";
  fetchImpl = async () => res(200, JSON.stringify({ bridge: "v1", status: 200, data: { version: "9.9.9", aiAvailable: true } }));
  const ping = await pingArc();
  assert.ok(ping.ok && ping.version === "9.9.9" && ping.aiAvailable, JSON.stringify(ping));
  assert.strictEqual(mem.arcLastPing.ok, true, "ping record stored");
  const f0 = fetches[0];
  assert.strictEqual(f0.url, STAGE, "posts to the web app URL itself");
  assert.strictEqual(f0.init.method, "POST");
  assert.deepStrictEqual(f0.init.headers, { "content-type": "text/plain;charset=utf-8" }, "no x-arc-bridge / authorization");
  assert.strictEqual(f0.init.credentials, "include");
  assert.strictEqual(f0.init.redirect, "follow");
  assert.strictEqual(f0.init.cache, "no-store");
  assert.ok(f0.init.signal, "timeout signal attached");
  assert.deepStrictEqual(JSON.parse(f0.init.body), { action: "bridge", method: "GET", path: "/api/bridge/v1/ping", body: null, extensionVersion: "6.8.0" });
  assert.ok(!JSON.stringify(f0).includes("secret-bridge-token"), "the token is never sent to Apps Script");

  fetches.length = 0;
  fetchImpl = async () => res(200, JSON.stringify({ bridge: "v1", status: 409, data: conflict }));
  const linked = await send({ type: "arc-api", method: "POST", path: "/api/bridge/v1/link", body: { engagementId: "e1" } });
  assert.deepStrictEqual(linked, { ok: false, status: 409, error: "Linked to another engagement", data: conflict });
  assert.deepStrictEqual(JSON.parse(fetches[0].init.body).body, { engagementId: "e1" });

  fetchImpl = async () => res(200, "<html><title>Sign in - Google Accounts</title></html>", "https://accounts.google.com/ServiceLogin?continue=x");
  assert.strictEqual((await arcFetch("GET", "/api/bridge/v1/engagements")).error, G.SIGN_IN);
  fetchImpl = async () => res(200, JSON.stringify({ result: "ok" }));
  assert.strictEqual((await arcFetch("GET", "/api/bridge/v1/engagements")).error, G.NO_BRIDGE);
  fetchImpl = async () => { throw new TypeError("Failed to fetch"); };
  assert.deepStrictEqual(await arcFetch("GET", "/api/bridge/v1/engagements"), { ok: false, status: 0, error: "Arc on Google Apps Script is not reachable. Check you are signed in to Google with your harness.io account in this Chrome profile, then try again." });
  fetchImpl = async () => { const e = new Error("aborted"); e.name = "AbortError"; throw e; };
  assert.strictEqual((await arcFetch("GET", "/api/bridge/v1/engagements")).error, "Arc did not answer in time.");
  const n = fetches.length;
  assert.strictEqual((await arcFetch("GET", "/api/other")).error, "Blocked: not an Arc bridge path", "path guard still applies");
  assert.strictEqual(fetches.length, n, "blocked call never fetched");
  const cfg = await send({ type: "arc-config" });
  assert.deepStrictEqual(cfg, { url: STAGE, hasToken: false, gas: true });

  // ---- non-GAS HTTP unchanged
  mem.arcUrl = "http://localhost:3000"; fetches.length = 0;
  fetchImpl = async () => res(200, JSON.stringify({ version: "1" }), "http://localhost:3000/api/bridge/v1/ping");
  const local = await arcFetch("GET", "/api/bridge/v1/ping");
  assert.deepStrictEqual(local, { ok: true, status: 200, data: { version: "1" } });
  assert.strictEqual(fetches[0].url, "http://localhost:3000/api/bridge/v1/ping");
  assert.deepStrictEqual(fetches[0].init.headers, { accept: "application/json", "x-arc-bridge": "v1", authorization: "Bearer secret-bridge-token" });
  assert.strictEqual(fetches[0].init.credentials, "omit");
  fetchImpl = async () => { throw new TypeError("Failed to fetch"); };
  assert.strictEqual((await arcFetch("GET", "/api/bridge/v1/ping")).error, "Arc is not reachable at http://localhost:3000 — start it with `aube run dev` in PSArc.");
  mem.arcUrl = "https://arc.example.com/whatever";
  assert.strictEqual((await arcFetch("GET", "/api/bridge/v1/ping")).error, "Arc is not reachable at https://arc.example.com.", "no aube hint for a hosted Arc");

  // ---- openArcTab URL translation
  assert.strictEqual(G.tabUrl(STAGE, "/#/?e=northwind-2026&p=account-sync"), STAGE + "?e=northwind-2026&p=account-sync");
  assert.strictEqual(G.tabUrl(PROD, "/"), PROD);
  assert.strictEqual(G.tabUrl(PROD, "/?e=a%20b"), PROD + "?e=a+b");
  assert.strictEqual(G.tabPattern(STAGE + "?old=1"), STAGE + "*");
  mem.arcUrl = PROD; tabCalls.length = 0; tabsOpen = [];
  await send({ type: "arc-open-tab", path: "/#/?e=e1&p=account-sync" });
  assert.deepStrictEqual(tabCalls, [{ query: { url: PROD + "*" } }, { create: PROD + "?e=e1&p=account-sync" }]);
  tabCalls.length = 0; tabsOpen = [{ id: 5, windowId: 2 }];
  await openArcTab("/#/?e=e2");
  assert.deepStrictEqual(tabCalls, [{ query: { url: PROD + "*" } }, { update: 5, url: PROD + "?e=e2" }], "reuses an open web app tab");
  mem.arcUrl = "http://localhost:3000"; tabCalls.length = 0; tabsOpen = [];
  await openArcTab("/#/?e=e1&p=account-sync");
  assert.deepStrictEqual(tabCalls, [{ query: { url: "http://localhost:3000/*" } }, { create: "http://localhost:3000/#/?e=e1&p=account-sync" }], "local Arc tab unchanged");

  console.log("gas transport: all assertions passed");
})().catch((e) => { console.error(e); process.exit(1); });
