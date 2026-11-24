// node dev/test-discover.js
const assert = require("assert"), fs = require("fs"), path = require("path");
global.HACore = require("../companion-core.js");
global.HACIS = require("../cis-checks.js");
const D = require("../discover-engine.js");
const C = global.HACore;
const plan = C.planFromCustomer({
  name: "Acme", harnessAccountId: "ACMEDEMO", modules: ["CD", "CI", "STO"], startDate: "2026-08-01", endDate: "2026-11-30",
  answers: C.parseAnswers("CD | Deploy target? | EKS\nPL | SSO provider? | Okta"),
  milestones: [{ id: "k1", title: "Onboarding I - CD", module: "CD", dueDate: "2026-10-01", status: "in_progress", percentComplete: 40 }]
}, null);
const inv = {
  licenses: { CD: { status: "ACTIVE" }, CI: { status: "ACTIVE" }, STO: { status: "ACTIVE", expiryTime: Date.parse("2026-11-17") } },
  auth: { authenticationMechanism: "USER_PASSWORD", twoFactorEnforced: false },
  orgs: [{ identifier: "default", name: "default" }], userGroups: null,
  connectors: [{ name: "github", type: "Github", status: "SUCCESS" }, { name: "eks", type: "K8sCluster", status: "FAILURE" }],
  pipelines: [{ name: "build", modules: ["ci"], storeType: "INLINE" }], services: [{ name: "api" }], delegates: [{ name: "d1", connected: true }],
  gitopsAgents: [], workspaces: null, serviceAccounts: [], errors: { userGroups: "403" }
};
const now = new Date("2026-10-28T12:00:00");
const res = D.compare(inv, plan, { now });
assert.ok(res.rows.length > 5, "rows produced");
res.rows.forEach((r) => assert.ok(D.STATUS.includes(r.status) && r.area && r.title, JSON.stringify(r)));
const ms = res.rows.find((r) => /Onboarding I/.test(r.title));
assert.ok(ms && ms.status === "overdue", "past-due unfinished milestone is overdue: " + JSON.stringify(ms));
assert.ok(res.rows.some((r) => r.area === "Package" && r.status === "partial" && /STO/.test(r.title)), "STO licensed but unused shows partial");
assert.ok(res.rows.some((r) => r.area === "Security (CIS)"), "CIS rows included");
assert.equal(typeof res.cisScore, "number");
assert.deepStrictEqual(Object.values(res.summary).slice(1).reduce((a, b) => a + b), res.summary.total);
const changes = D.diff(res.rows.map((r) => Object.assign({}, r, { status: "yes" })), res.rows);
assert.ok(changes.length && changes.every((c) => c.from === "yes"));
const ag = D.toAgenda(res.rows);
assert.ok(ag.length && ag.length <= 8 && ag.some((a) => /^Overdue: /.test(a.title)));
const md = D.toMarkdown(res, { customer: "Acme", account: "ACMEDEMO", at: "today" });
assert.ok(/^# Discover: Acme/.test(md) && /## Milestones/.test(md));
console.log("discover ok:", JSON.stringify(res.summary), "CIS", res.cisScore);
