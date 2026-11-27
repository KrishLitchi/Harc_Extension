// Specs for the extension's Calls & decisions card and the Companion-to-Arc call mapping. They run
// the REAL extension files (indirect eval into the happy-dom global) with Arc and the background
// stubbed.
//
//   cd ../PSArc && node_modules/.bin/vitest run --config ../harness-advisor-arc/dev/vitest.config.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const load = (file) => (0, eval)(readFileSync(join(ROOT, file), "utf8") + "\n//# sourceURL=" + file);
const ACCOUNT = "NWPAYDEMO01";
const ENGAGEMENT = "initech-2025q4";

const COMPANION = {
  customers: { [ACCOUNT]: { key: ACCOUNT, name: "Initech", harnessAccountId: ACCOUNT } },
  calls: {
    [ACCOUNT]: [
      { id: "call-2", n: 2, status: "planned", segments: [], minutes: 0, attendees: [], notes: [] },
      {
        id: "call-1",
        n: 1,
        status: "finished",
        eventTitle: "Initech weekly",
        attendees: ["a", "b", "c"],
        minutes: 0,
        segments: [
          { start: "2026-11-20T15:00:00Z", end: "2026-11-20T15:20:00Z" },
          { start: "2026-11-20T15:30:00Z", end: "2026-11-20T16:10:00Z" },
        ],
        notes: [
          { id: "n1", kind: "decision", text: "Harness recommended OPA; Initech agreed", module: "CD", owner: "", at: "2026-11-20T15:40:00Z" },
          { id: "n2", kind: "red", text: "Blocked on the network team", module: "", owner: "Raj", at: "bad" },
          { id: "", kind: "note", text: "dropped: no id" },
        ],
      },
    ],
  },
};

const SUMMARY = {
  customerName: "Initech",
  cadence: { expected: { hoursPerWeek: 5, basis: "level", label: "5 h/week, the Enterprise default" }, actual: { hoursPerWeek: 0.3, calls: 1, lastCallAt: "2026-11-20T15:00:00.000Z", daysSinceLastCall: 7 }, health: "off_track", ratio: 0.1 },
  slots: [{ start: "2026-11-30T15:00:00.000Z", end: "2026-11-30T16:00:00.000Z", engineerLabel: "Mon 30 Nov, 20:30 GMT+5:30", customerLabel: "Mon 30 Nov, 09:00 CST" }],
  zones: { engineer: "Asia/Kolkata", customer: "America/Chicago", fellBack: [] },
  decisions: [{ id: "d1", noteKey: "c1:n1", callId: "c1", at: "2026-11-20T15:40:00Z", text: "Harness recommended OPA; Initech agreed", suggestedBy: "harness", outcome: "accepted" }],
  signals: [{ id: "s1", noteKey: "c1:n2", callId: "c1", at: "2026-11-20T15:00:00Z", kind: "blocker", text: "Blocked on the network team", speaker: "Raj" }],
  calls: [],
  slackDraft: ":rotating_light: Initech: 1 call signal to look at",
};

describe("arc-calls-collect", () => {
  beforeEach(() => {
    delete globalThis.ArcCalls;
    load("arc/arc-calls-collect.js");
  });

  // @req call-cadence-decisions:8.2
  it("maps the Companion's started calls and their notes into the bridge shape", () => {
    const got = globalThis.ArcCalls.collect(COMPANION, ACCOUNT);
    expect(got.customerName).toBe("Initech");
    expect(got.calls).toHaveLength(1);
    const [c] = got.calls;
    expect(c).toMatchObject({ externalId: "call-1", start: "2026-11-20T15:00:00.000Z", durationMin: 60, title: "Initech weekly", attendees: 3, source: "companion" });
    expect(c.notes).toEqual([
      { id: "n1", kind: "decision", text: "Harness recommended OPA; Initech agreed", module: "CD", at: "2026-11-20T15:40:00Z" },
      { id: "n2", kind: "red", text: "Blocked on the network team", owner: "Raj" },
    ]);
  });

  // @req call-cadence-decisions:8.4
  it("finds the customer by harnessAccountId and returns nothing for an unknown account", () => {
    const store = { customers: { "c-initech": { name: "Initech", harnessAccountId: ACCOUNT } }, calls: { "c-initech": COMPANION.calls[ACCOUNT] } };
    expect(globalThis.ArcCalls.collect(store, ACCOUNT).calls).toHaveLength(1);
    expect(globalThis.ArcCalls.collect(store, "OTHER").calls).toEqual([]);
  });
});

describe("arc-calls card", () => {
  function callsCtx(collected = { calls: [{ externalId: "call-1" }] }) {
    delete globalThis.ArcBridge;
    load("arc/arc-calls.js");
    const arc = vi.fn(async (method) => (method === "GET" ? SUMMARY : { ...SUMMARY, added: 1, updated: 0, newDecisions: 1, newSignals: 1 }));
    const bg = vi.fn(async (m) => (m.type === "arc-calls-collect" ? collected : { ok: true, results: [{ id: "slack", label: "Post to the customer's Slack channel", ok: true }], at: "2026-11-27T10:00:00.000Z" }));
    const ctx = { state: { engagement: { id: ENGAGEMENT }, account: { id: ACCOUNT }, busy: null, log: [] }, arc, bg, render: vi.fn(), toast: vi.fn() };
    return { C: globalThis.ArcBridge.calls, ctx, arc, bg };
  }

  // @req call-cadence-decisions:8.1
  it("loads the summary with the engineer's time zone and keeps the draft", async () => {
    const { C, ctx, arc } = callsCtx();
    await C.load(ctx);
    expect(arc.mock.calls[0][0]).toBe("GET");
    expect(arc.mock.calls[0][1]).toMatch(new RegExp("^/api/bridge/v1/sync/" + ENGAGEMENT + "/calls(\\?tz=.+)?$"));
    expect(ctx.state.calls.summary.cadence.health).toBe("off_track");
    expect(ctx.state.calls.draft).toBe(SUMMARY.slackDraft);
  });

  // @req call-cadence-decisions:8.2
  it("sends the collected calls with the account id and shows the counts", async () => {
    const { C, ctx, arc } = callsCtx();
    await C.load(ctx);
    await C.handlers(ctx).onCallsPush();
    const [method, url, body] = arc.mock.calls[1];
    expect(method).toBe("POST");
    expect(url).toBe("/api/bridge/v1/sync/" + ENGAGEMENT + "/calls");
    expect(body).toMatchObject({ accountId: ACCOUNT, calls: [{ externalId: "call-1" }] });
    expect(ctx.state.calls.result).toEqual({ added: 1, updated: 0, newDecisions: 1, newSignals: 1 });
    expect(ctx.state.log[0].title).toBe("Sent calls to Arc");
  });

  // @req call-cadence-decisions:8.2
  it("posts nothing when the Companion has no finished calls", async () => {
    const { C, ctx, arc } = callsCtx({ calls: [] });
    await C.load(ctx);
    await C.handlers(ctx).onCallsPush();
    expect(arc).toHaveBeenCalledTimes(1);
    expect(ctx.state.calls.error).toMatch(/no finished calls/);
  });

  // @req call-cadence-decisions:7.3
  it("posts the edited Slack draft only when Send is pressed, Slack only", async () => {
    const { C, ctx, bg } = callsCtx();
    await C.load(ctx);
    expect(bg).not.toHaveBeenCalled();
    const H = C.handlers(ctx);
    H.onCallsEdit("Edited signals");
    await H.onCallsSend();
    const send = bg.mock.calls.find((c) => c[0].type === "arc-notify-send")[0];
    expect(send).toEqual({ type: "arc-notify-send", accountId: ACCOUNT, slackText: "Edited signals" });
    expect(ctx.state.calls.sent.ok).toBe(true);
  });

  // @req call-cadence-decisions:9.1
  it("renders the cadence, a slot, the decision and the open signal", async () => {
    const { C, ctx } = callsCtx();
    await C.load(ctx);
    const h = (tag, attrs, ...kids) => ({ tag, text: attrs && attrs.text, kids: kids.flat(Infinity).filter(Boolean) });
    const text = (n) => (n ? [n.text || "", ...(n.kids || []).map((k) => (typeof k === "string" ? k : text(k)))].join(" ") : "");
    const out = text(C.card(ctx.state, C.handlers(ctx), { h }));
    expect(out).toContain("Off track");
    expect(out).toContain("0.3 of 5 h/week");
    expect(out).toContain("Mon 30 Nov, 09:00 CST");
    expect(out).toContain("Harness recommended OPA");
    expect(out).toContain("Blocker (Raj)");
    expect(out).toContain("Send to Slack");
  });

  // @req call-cadence-decisions:5.1
  it("says so when no hour suits both time zones", async () => {
    const { C, ctx } = callsCtx();
    await C.load(ctx);
    ctx.state.calls.summary = { ...SUMMARY, slots: [] };
    const h = (tag, attrs, ...kids) => ({ tag, text: attrs && attrs.text, kids: kids.flat(Infinity).filter(Boolean) });
    const text = (n) => (n ? [n.text || "", ...(n.kids || []).map((k) => (typeof k === "string" ? k : text(k)))].join(" ") : "");
    expect(text(C.card(ctx.state, C.handlers(ctx), { h }))).toContain("No hour in the next two weeks falls inside both working days (Asia/Kolkata · America/Chicago)");
  });
});
