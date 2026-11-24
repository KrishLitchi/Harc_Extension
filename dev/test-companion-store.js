// Node test of companion-store.js (v2) against an in-memory chrome.storage.local.  node dev/test-companion-store.js
const assert = require("assert"), fs = require("fs"), path = require("path");
let mem = {};
global.chrome = { storage: { local: {
  get: (keys) => Promise.resolve(Object.fromEntries(keys.filter((k) => k in mem).map((k) => [k, JSON.parse(JSON.stringify(mem[k]))]))),
  set: (o) => { Object.assign(mem, JSON.parse(JSON.stringify(o))); return Promise.resolve(); }
} } };
global.HACore = require("../companion-core.js");
const C = global.HACore;
const S = require("../companion-store.js");
const demo = fs.readFileSync(path.join(__dirname, "demo-plan.json"), "utf8");

(async () => {
  let s = await S.load();
  assert.deepStrictEqual(Object.keys(s.customers), [], "empty to start");

  // Create customer: validation, then the happy path.
  let r = await S.saveCustomer({ name: "" });
  assert.ok(!r.ok && /name is required/.test(r.errors[0]));
  r = await S.saveCustomer({ name: "Acme", slackWebhook: "https://example.com/x", aeSlackId: "bob" });
  assert.equal(r.errors.length, 2, "bad webhook and AE id rejected");
  r = await S.saveCustomer({ name: "Acme Corp", harnessAccountId: "ACMEDEMO", modules: ["CD", "CI"], kantataUrl: "https://acme.mavenlink.com/workspaces/4242", answers: C.parseAnswers("CD | Deploy target? | EKS") });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.key, "ACMEDEMO");
  assert.equal(r.customer.kantataWorkspaceId, "4242", "workspace id read from the Kantata link");
  r = await S.saveCustomer({ name: "No Account Inc" });
  assert.equal(r.key, "c-no-account-inc", "no account id: keyed by name");
  s = await S.load();
  assert.equal(S.pickKey(s, "ACMEDEMO"), "ACMEDEMO");
  assert.equal(S.pickKey(s, "OTHER"), "c-no-account-inc", "unknown account falls back to last used");

  // Edit keeps what the form doesn't send.
  r = await S.saveCustomer({ name: "Acme Corporation" }, "ACMEDEMO");
  s = await S.load();
  assert.equal(s.customers.ACMEDEMO.name, "Acme Corporation");
  assert.equal(s.customers.ACMEDEMO.kantataWorkspaceId, "4242", "edit merges");

  // HArc plan pack into an existing customer.
  r = await S.savePlanText(demo, "ACMEDEMO");
  assert.ok(r.ok, JSON.stringify(r.errors));
  r = await S.attachKantata("ACMEDEMO", [{ id: "77", title: "Onboarding I - CD", state: "started", story_type: "milestone", parent_id: null, due_date: "2026-12-01", percentage_complete: 40 }]);
  assert.ok(r.ok, JSON.stringify(r));
  s = await S.load();
  assert.ok(s.customers.ACMEDEMO.milestones.some((m) => m.id === "k77"), "Kantata milestone ids are k+story id");

  // Separate stored calls; pause/resume stays in one call.
  s = await S.load();
  const c1 = S.newCallRecord(S.nextCallNumber(s, "ACMEDEMO"));
  assert.equal(c1.n, 1);
  c1.status = "live"; c1.segments = [{ start: "2026-10-01T10:00:00Z", end: "2026-10-01T10:20:00Z" }, { start: "2026-10-01T10:30:00Z", end: "2026-10-01T10:55:00Z" }];
  assert.equal(Math.round(C.segmentMinutes(c1.segments)), 45, "paused time not counted");
  await S.saveCall("ACMEDEMO", c1);
  s = await S.load();
  assert.equal(S.currentCall(s, "ACMEDEMO").id, c1.id);
  c1.status = "finished"; c1.final = { date: "2026-10-01", finishedAt: "2026-10-01T11:00:00Z", tldr: "first" };
  await S.saveCall("ACMEDEMO", c1);
  s = await S.load();
  assert.equal(S.currentCall(s, "ACMEDEMO"), null, "finished call is no longer current");
  assert.equal(S.historyOf(s, "ACMEDEMO")[0].tldr, "first", "finished calls feed the next agenda");
  const c2 = S.newCallRecord(S.nextCallNumber(s, "ACMEDEMO"));
  assert.equal(c2.n, 2, "call numbers increase");
  await S.saveCall("ACMEDEMO", c2);
  s = await S.load();
  assert.deepStrictEqual(S.callsOf(s, "ACMEDEMO").map((c) => c.n), [2, 1], "both calls kept, newest first");
  await S.deleteCall("ACMEDEMO", c2.id);
  s = await S.load();
  assert.equal(S.callsOf(s, "ACMEDEMO").length, 1);

  // Discover snapshots, newest first.
  await S.saveDiscover("ACMEDEMO", { at: "a", rows: [] });
  await S.saveDiscover("ACMEDEMO", { at: "b", rows: [] });
  s = await S.load();
  assert.equal(s.discover.ACMEDEMO[0].at, "b");

  // Global settings merge.
  await S.setGlobal({ kantataToken: "t" });
  await S.setGlobal({ myName: "K" });
  s = await S.load();
  assert.deepStrictEqual(s.config.global, { kantataToken: "t", myName: "K" });

  await S.removeCustomer("ACMEDEMO");
  s = await S.load();
  assert.ok(!s.customers.ACMEDEMO && !s.calls.ACMEDEMO && !s.discover.ACMEDEMO, "remove clears everything for that customer");
  console.log("companion store ok");
})().catch((e) => { console.error(e); process.exit(1); });
