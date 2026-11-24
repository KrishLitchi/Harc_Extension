// Node logic test for companion-core.js. Fictional data only.  Run: node dev/test-core.js
const assert = require("assert");
const C = require("../companion-core.js");
const fs = require("fs");
const demo = fs.readFileSync(__dirname + "/demo-plan.json", "utf8");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("validatePlan accepts demo and rejects bad input", () => {
  const v = C.validatePlan(demo); assert.ok(v.ok, JSON.stringify(v.errors));
  assert.equal(v.plan.modules.length, 5);
  assert.ok(!C.validatePlan("{").ok);
  assert.ok(!C.validatePlan({ schema: "x" }).ok);
  assert.ok(!C.validatePlan({ schema: C.PLAN_SCHEMA, engagement: {} }).ok);
  assert.ok(!C.validatePlan({ schema: C.PLAN_SCHEMA, engagement: { customer: "A" } }).ok);
  const bad = C.validatePlan({ schema: C.PLAN_SCHEMA, engagement: { customer: "A" }, modules: [{ module: "CI", answered: 9, total: 3 }, { nope: 1 }], milestones: [{ title: "x", dueDate: "11/2" }, {}] });
  assert.ok(bad.ok); assert.equal(bad.plan.modules[0].answered, 3); assert.equal(bad.plan.milestones[0].dueDate, ""); assert.ok(bad.errors.length >= 3);
});

const plan = C.validatePlan(demo).plan;
const now = new Date("2026-10-28T10:00:00");

t("agenda: overdue, burn, blocked, discovery, drift, carry-over", () => {
  const hist = [{ date: "2026-10-21", openActions: [{ text: "Send the environment list", owner: "Sam", module: "CD" }], uncovered: [{ title: "IaCM state backend", module: "IaCM" }], nextAgenda: ["Review canary template"] }];
  const a = C.buildAgenda({ plan, history: hist, now, commitments: { commitments: [1, 2] } });
  const titles = a.map((x) => x.title).join("\n");
  assert.match(titles, /Follow up: Send the environment list/);
  assert.match(titles, /Not covered last time: IaCM state backend/);
  assert.match(titles, /CD: 2 blocking questions/);
  assert.match(titles, /ONBOARDING I - CI is 18 days past/);
  assert.match(titles, /ONBOARDING II - CD: 67% of hours used for 30% complete/);
  assert.match(titles, /GitOps discovery is 20% answered/);
  assert.match(titles, /Purchased but not planned: STO/);
  assert.match(titles, /Work outside the package: .*GITOPS/);
  assert.match(titles, /Re-check 2 account commitments/);
  assert.equal(a[0].kind, "carryover");
  assert.ok(new Set(a.map((x) => x.id)).size === a.length, "stable unique ids");
  assert.ok(C.agendaMinutes(a) > 30);
});

t("agenda without a plan still carries over", () => {
  assert.equal(C.buildAgenda({ plan: null, history: [], now }).length, 0);
});

t("extract from transcript (plain, VTT-ish, speaker)", () => {
  const txt = `WEBVTT\n\n00:01:02.000 --> 00:01:05.000\nSam: We decided to go with canary for the payments service.\n\n[00:05:10] Priya: I'll send the environment list by Friday.\nSam: We are blocked on the IAM role for the delegate.\nPriya: The CI migration went well and is complete.\nSam: Can we escalate the SSO ticket to support?\nWhat is the rollback policy for tier 1 services?\nok thanks`;
  const r = C.extractFromTranscript(txt);
  const kinds = r.map((x) => x.kind);
  assert.deepEqual(kinds.sort(), ["action", "decision", "escalate", "green", "question", "red"].sort());
  assert.equal(r.find((x) => x.kind === "action").owner, "Priya");
  assert.equal(r.find((x) => x.kind === "red").module, "PL");
});

const ics = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:Acme + Harness CD sync", "DTSTART:20261028T140000Z", "DTEND:20261028T153000Z",
  "ATTENDEE;CN=Sam Lee:mailto:sam@acme.test", "DESCRIPTION:Agenda\\, CD rollout", "END:VEVENT", "BEGIN:VEVENT", "SUMMARY:Later call", "DTSTART:20261029T140000Z", "DURATION:PT30M", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
t("ICS parse + pick", () => {
  const ev = C.parseICS(ics);
  assert.equal(ev.length, 2); assert.equal(ev[0].durationMin, 90); assert.equal(ev[1].durationMin, 30);
  assert.equal(ev[0].attendees[0], "Sam Lee"); assert.match(ev[0].description, /Agenda, CD/);
  assert.equal(C.pickEvent(ev, new Date("2026-10-28T16:00:00Z")).summary, "Acme + Harness CD sync");
  assert.equal(C.pickEvent(ev, new Date("2026-10-20T00:00:00Z")).summary, "Acme + Harness CD sync");
  assert.equal(C.pickEvent([], now), null);
});

t("hours rounding", () => {
  assert.equal(C.roundHours(90), 1.5); assert.equal(C.roundHours(50), 0.75); assert.equal(C.roundHours(55), 1);
  assert.equal(C.roundHours(5), 0.25); assert.equal(C.roundHours(0), 0.25); assert.equal(C.roundHours(68), 1.25);
});

const call = {
  date: "2026-10-28", minutes: 80, milestoneId: "m2", attendees: ["Sam Lee", "Priya N"],
  agenda: [{ id: "a1", title: "Close CD blockers", kind: "blocked", status: "covered", module: "CD" }, { id: "a2", title: "IaCM state backend", kind: "carryover", status: "open", module: "IaCM" }],
  notes: [
    { id: "n1", kind: "decision", text: "Use canary for payments", module: "CD" },
    { id: "n2", kind: "action", text: "Send environment list by Friday", owner: "Priya", module: "CD" },
    { id: "n3", kind: "red", text: "IAM role for delegate not provisioned <urgent> & blocking", module: "PL" },
    { id: "n4", kind: "green", text: "CI migration finished", module: "CI" },
    { id: "n5", kind: "escalate", text: "SSO ticket stuck with support", module: "PL" }
  ],
  nextAgenda: ["Walk the canary template"]
};
const ctx = { plan, now };

t("time entry", () => {
  const e = C.buildTimeEntry(call, ctx);
  assert.equal(e.hours, 1.25); assert.equal(e.milestone, "ONBOARDING II - CD"); assert.ok(e.description.length <= 500);
  assert.match(e.description, /Acme Corp/); assert.match(e.description, /canary/);
  assert.match(e.text, /1.25h/);
});

t("missing updates names the gaps", () => {
  const g = C.missingUpdates(call, ctx).join("\n");
  assert.match(g, /1 agenda item was not marked/);
  assert.equal(C.missingUpdates(Object.assign({}, call, { agenda: call.agenda.map((a) => Object.assign({}, a, { status: "covered" })) }), ctx).some((x) => /agenda item/.test(x)), false);
  const empty = C.missingUpdates({ date: "x", notes: [], agenda: [] }, ctx).join("\n");
  assert.match(empty, /Nothing was captured/); assert.match(empty, /No decisions/); assert.match(empty, /No Kantata milestone/); assert.match(empty, /No call duration/);
  assert.match(C.missingUpdates({ notes: [], agenda: [] }, { plan: { engagement: { customer: "X" } } }).join("\n"), /No AE configured/);
});

t("MoM markdown", () => {
  const md = C.buildMoM(call, ctx);
  assert.match(md, /^# Acme Corp \(demo\) — Minutes of meeting/);
  assert.match(md, /## 🔴 Red flags/); assert.match(md, /## Action items\n- Send environment list by Friday \(Priya\) \[CD\]/);
  assert.match(md, /Customer still owes/); assert.match(md, /## Next call agenda\n- Walk the canary template/);
  assert.ok(!/## Open questions/.test(md), "empty sections are omitted");
});

t("Slack post: tags AE, escapes, blocks valid", () => {
  const s = C.buildSlack(call, ctx);
  assert.match(s.text, /<@U012ABCDE>/); assert.match(s.text, /&lt;urgent&gt; &amp; blocking/);
  assert.equal(s.payload.blocks[0].type, "header");
  assert.ok(s.payload.blocks.length <= 50);
  s.payload.blocks.forEach((b) => { if (b.type === "section") assert.ok(b.text.text.length <= 3000); });
  assert.match(s.text, /🚨 1 escalation/);
  const calm = C.buildSlack({ date: "2026-10-28", notes: [{ kind: "green", text: "All good" }] }, ctx);
  assert.match(calm.text, /No escalations/); assert.match(calm.text, /FYI <@U012ABCDE>/);
  const noId = C.buildSlack(call, { plan: { engagement: { customer: "Z", aeName: "Pat <x>" } } });
  assert.match(noId.text, /@Pat &lt;x&gt;/);
});

t("finalizeCall carries open work forward and feeds the next agenda", () => {
  const h = C.finalizeCall(call, ctx);
  assert.equal(h.openActions.length, 1); assert.equal(h.uncovered[0].title, "IaCM state backend");
  const a = C.buildAgenda({ plan, history: [h], now });
  assert.ok(a.some((x) => /Follow up: Send environment list/.test(x.title)));
  assert.ok(a.some((x) => x.title === "Walk the canary template"));
});

t("AI prompt + result roundtrip", () => {
  const p = C.buildAIPrompt(Object.assign({}, call, { transcript: "Sam: hi" }), ctx);
  assert.match(p, /harc\.callsummary\/1/); assert.match(p, /Sam: hi/);
  const reply = "Sure!\n```json\n" + JSON.stringify({ schema: C.AI_SCHEMA, tldr: "Good call.", decisions: ["Use canary"], actions: [{ text: "Send list", owner: "Priya", due: "2026-10-30" }], redFlags: ["IAM blocked"], greenFlags: [], escalations: ["SSO"], openQuestions: ["Rollback?"], nextAgenda: ["Template"] }) + "\n```";
  const r = C.parseAIResult(reply);
  assert.ok(r.ok); assert.equal(r.notes.length, 5); assert.equal(r.tldr, "Good call."); assert.match(r.notes.find((x) => x.kind === "action").text, /by 2026-10-30/);
  assert.ok(!C.parseAIResult("nothing").ok); assert.ok(!C.parseAIResult('{"schema":"x"}').ok);
});

t("Kantata parse + merge keeps HArc milestones", () => {
  const items = [
    { id: 1, title: "ONBOARDING II - CD (Finance Milestone)", story_type: "milestone", parent_id: null, position: 1, state: "started", due_date: "2026-11-20", percentage_complete: 40, sub_stories_time_estimate_in_minutes: 2520, sub_stories_billable_time_in_minutes: 600 },
    { id: 2, title: "Pipeline work", story_type: "task", parent_id: 1, state: "started", due_date: "2026-11-10" },
    { id: 3, title: "Done thing", story_type: "task", parent_id: 1, state: "completed" },
    { id: 4, title: "Closeout", story_type: "milestone", parent_id: null, position: 2, state: "not started" }
  ];
  const k = C.parseKantata({ result: JSON.stringify({ items }) });
  assert.ok(k.ok); assert.equal(k.milestones.length, 2);
  assert.equal(k.milestones[0].hoursBudget, 42); assert.equal(k.milestones[0].hoursLogged, 10); assert.equal(k.milestones[0].status, "in_progress");
  assert.deepEqual(k.milestones[0].openTasks, ["Pipeline work (due 2026-11-10)"]); assert.equal(k.milestones[0].module, "CD");
  assert.equal(k.milestones[1].status, "not_started");
  assert.ok(!C.parseKantata("[]").ok); assert.ok(!C.parseKantata("nope").ok);
  const inc = C.validatePlan({ schema: C.PLAN_SCHEMA, engagement: { customer: "Acme Corp (demo)" }, milestones: k.milestones }).plan;
  const merged = C.mergePlan(plan, inc);
  assert.equal(merged.milestones.filter((m) => m.source === "harc").length, 3);
  assert.equal(merged.milestones.filter((m) => m.source === "kantata").length, 2);
  assert.equal(merged.modules.length, 5); assert.equal(merged.engagement.aeSlackId, "U012ABCDE");
  assert.equal(C.mergePlan(merged, inc).milestones.length, 5, "refresh replaces, does not duplicate");
});

console.log("\n" + n + " groups passed");
const C2 = require("../companion-core.js");
assert.equal(C2.parseTimeRange("Tuesday, October 28 ⋅ 2:00 – 3:30pm"), 90);
assert.equal(C2.parseTimeRange("14:00-15:00"), 60);
assert.equal(C2.parseTimeRange("9am to 10:15am"), 75);
assert.equal(C2.parseTimeRange("11 - 12pm"), 60);
assert.equal(C2.parseTimeRange("no times here"), 0);
console.log("time range ok");

// regressions found while driving the panel
{
  const fs = require("fs"), path = require("path");
  const plan = C2.validatePlan(fs.readFileSync(path.join(__dirname, "demo-plan.json"), "utf8")).plan;
  const now = new Date("2026-10-28T12:00:00");
  const day1 = C2.buildAgenda({ plan, history: [], now });
  assert.ok(!day1.some((a) => /Work outside the package/.test(a.title) && /\bPL\b/.test(a.title)), "PL is not drift");
  const overdue = day1.find((a) => a.kind === "behind");
  const hist = [{ date: "2026-10-21", openActions: [], uncovered: [{ title: overdue.title, module: overdue.module }], nextAgenda: [overdue.title] }];
  const day2 = C2.buildAgenda({ plan, history: hist, now });
  assert.equal(day2.filter((a) => a.title.indexOf(overdue.title) >= 0).length, 1, "leftover that is re-derived shows once");
  assert.equal(C2.guessMilestone({ notes: [{ module: "CD" }], agenda: [] }, plan), "m2");
  assert.equal(C2.guessMilestone({ notes: [], agenda: [] }, plan), "");
}
console.log("regressions ok");

// ---- live capture helpers ----
(function () {
  var assert = require("assert"), C = require("../companion-core.js");
  var t = C.liveAppend("", "Sam", "We are");
  t = C.liveAppend(t, "Sam", "We are blocked on the firewall");
  assert.strictEqual(t, "Sam: We are blocked on the firewall\n", "progressive caption replaces the same line");
  t = C.liveAppend(t, "Sam", "We are blocked on the firewall");
  assert.strictEqual(t.split("\n").length, 2, "exact repeat ignored");
  t = C.liveAppend(t, "Jo", "Understood");
  t = C.liveAppend(t, "Sam", "Next point");
  assert.strictEqual(t.split("\n").filter(Boolean).length, 3, "speaker change adds lines");
  assert.strictEqual(C.liveAppend("", "", "hello"), "hello\n", "no speaker");
  assert.strictEqual(C.liveAppend("x\n", "A", "  "), "x\n", "blank ignored");
  assert.ok(C.hasSummarizeCue("okay, ready to summarize") && C.hasSummarizeCue("Ready to summarise."));
  assert.ok(!C.hasSummarizeCue("we will summarize later in the doc"));
  console.log("ok live capture helpers");
})();
