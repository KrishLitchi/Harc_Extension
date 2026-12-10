// Specs for the extension's Arc Sync guards: wrong-account apply refusal, relink on 409, the
// recipe description in the apply confirm, the remote-Arc host permission and the simulator's 403.
// They run the REAL extension files (indirect eval into the happy-dom global), with only the
// Harness session, the inventory reader and chrome.runtime stubbed.
//
//   cd ../PSArc && node_modules/.bin/vitest run --config ../harness-advisor-arc/dev/vitest.config.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { initialAccount } from "./sim-account.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const load = (file) => (0, eval)(readFileSync(join(ROOT, file), "utf8") + "\n//# sourceURL=" + file);
const ACCOUNT = "NWPAYDEMO01";
const ENGAGEMENT = "northwind-payments-2026q4";

const WRONG_ACCOUNT = {
  id: "rf-wrong-account",
  severity: "critical",
  title: "Snapshot is from a different Harness account",
  detail: "Northwind Payments is linked to OTHERACCT01, but this snapshot was read from NWPAYDEMO01.",
  recommendation: "Open Harness account OTHERACCT01 and sync again.",
};

const FREEZE_ITEM = {
  id: "governance:freeze-window:account:q4_change_freeze",
  area: "governance",
  title: "Freeze window q4_change_freeze",
  status: "missing",
  applyable: true,
  recipe: {
    method: "POST",
    path: "/ng/api/freeze",
    query: {},
    contentType: "application/yaml",
    body: "freeze:\n  identifier: q4_change_freeze\n",
    description: "Freeze window 2026-12-20 to 2027-01-04 (America/New_York), created Disabled",
  },
};

function report(redFlags, items = [FREEZE_ITEM]) {
  return {
    schema: "arc-bridge/report@1",
    engagementId: ENGAGEMENT,
    engagementName: "Northwind Payments",
    accountId: ACCOUNT,
    accountName: "Northwind Payments",
    generatedAt: "2026-11-24T10:00:00.000Z",
    snapshotAt: "2026-11-24T10:00:00.000Z",
    summary: { percentComplete: 40, done: 1, drift: 0, missing: items.length, manual: 0, needsAnswer: 0, unplanned: 0, redFlags: redFlags.length, arcCompleteness: 1, applyable: items.length, planned: 2 },
    areas: [{ id: "governance", label: "Governance", planned: 2, done: 1 }],
    items,
    redFlags,
    unplanned: [],
    scanErrors: [],
    nextActions: [],
  };
}

function freshNamespace(extra) {
  delete globalThis.ArcBridge;
  globalThis.ArcBridge = Object.assign({}, extra);
  return globalThis.ArcBridge;
}

// ------------------------------------------------------------------ harness-apply.js

describe("harness-apply guards", () => {
  let NS;
  let call;
  beforeEach(() => {
    call = vi.fn(async () => ({ status: "SUCCESS", data: {} }));
    NS = freshNamespace({ session: { call } });
    load("arc/harness-apply.js");
  });

  // @req account-sync:4.1
  it("treats a critical flag or the rf-wrong-account id (any severity) as blocking", () => {
    expect(NS.apply.blockingFlag(report([WRONG_ACCOUNT]))).toEqual(WRONG_ACCOUNT);
    const legacy = { ...WRONG_ACCOUNT, severity: "high" };
    expect(NS.apply.blockingFlag(report([legacy]))).toEqual(legacy);
    expect(NS.apply.blockingFlag(report([{ id: "rf-github-pat", severity: "high", title: "PAT" }]))).toBeNull();
    expect(NS.apply.blockingFlag(null)).toBeNull();
  });

  // @req account-sync:4.1
  it("treats summary.blocked wrong-account as blocking even without the flag", () => {
    const r = report([]);
    const blocked = { ...r, summary: { ...r.summary, blocked: "wrong-account" } };
    expect(NS.apply.blockingFlag(blocked)).toMatchObject({ id: "rf-wrong-account", severity: "critical" });
    expect(NS.apply.blockingFlag(r)).toBeNull();
  });

  // @req account-sync:4.1
  it("refuses every write while a wrong-account report is armed, and writes again once cleared", async () => {
    NS.apply.guard(report([WRONG_ACCOUNT]));
    const blocked = await NS.apply.execute(FREEZE_ITEM.recipe);
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain("Blocked");
    expect(call).not.toHaveBeenCalled();

    NS.apply.guard(report([]));
    const created = await NS.apply.execute(FREEZE_ITEM.recipe);
    expect(created.ok).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);
  });

  // @req account-sync:3.1
  it("carries the recipe description into the confirm description, and null when absent", () => {
    expect(NS.apply.describe(FREEZE_ITEM.recipe).description).toBe(FREEZE_ITEM.recipe.description);
    const { description: _omit, ...bare } = FREEZE_ITEM.recipe;
    expect(NS.apply.describe(bare).description).toBeNull();
  });

  // @req account-sync:5.5
  it("reads a 409 linked-elsewhere conflict from the top-level or the Nitro data body", () => {
    const err = (status, data) => Object.assign(new Error("conflict"), { status, data });
    expect(NS.apply.linkConflict(err(409, { code: "linked-elsewhere", linkedAccountId: "OTHERACCT01" }))).toBe("OTHERACCT01");
    expect(NS.apply.linkConflict(err(409, { statusCode: 409, data: { code: "linked-elsewhere", linkedAccountId: "OTHERACCT02" } }))).toBe("OTHERACCT02");
    expect(NS.apply.linkConflict(err(409, { code: "something-else" }))).toBeNull();
    expect(NS.apply.linkConflict(err(400, { code: "linked-elsewhere" }))).toBeNull();
  });
});

// ------------------------------------------------------------------ arc-content.js

function contentHarness({ linkConflict = null, confirm = true, reconcileReport = report([]), routes = () => null } = {}) {
  const calls = [];
  const ui = {
    handlers: null,
    render: vi.fn(),
    toast: vi.fn(),
    confirmText: vi.fn(async () => confirm),
    confirmApply: vi.fn(async () => true),
  };
  let linkAttempts = 0;
  const arcApi = (req) => {
    calls.push(req);
    const routed = routes(req);
    if (routed) return routed;
    if (req.path === "/api/bridge/v1/ping") return { ok: true, status: 200, data: { ok: true, version: "1" } };
    if (req.path.startsWith("/api/bridge/v1/engagements?")) {
      return { ok: true, status: 200, data: { engagements: [{ id: ENGAGEMENT, name: "Northwind Payments" }], linked: null } };
    }
    if (req.path.endsWith("/link")) {
      linkAttempts += 1;
      if (linkConflict && linkAttempts === 1) {
        return { ok: false, status: 409, error: "Linked elsewhere", data: { statusCode: 409, data: { code: "linked-elsewhere", linkedAccountId: linkConflict } } };
      }
      return { ok: true, status: 200, data: { accountId: ACCOUNT } };
    }
    if (req.path === "/api/bridge/v1/reconcile") return { ok: true, status: 200, data: { report: reconcileReport } };
    return { ok: true, status: 200, data: {} };
  };
  globalThis.chrome = {
    runtime: {
      getManifest: () => ({ version: "6.7.0" }),
      lastError: undefined,
      onMessage: { addListener: () => undefined },
      sendMessage: (msg, cb) => {
        const res = msg.type === "arc-api" ? arcApi(msg) : msg.type === "arc-config" ? { url: "http://localhost:3000" } : { ok: true };
        queueMicrotask(() => cb(res));
      },
    },
  };
  const session = { accountIdFromUrl: () => ACCOUNT, call: vi.fn(async () => ({ status: "SUCCESS" })) };
  const NS = freshNamespace({
    session,
    inventory: { collect: async () => ({ schema: "arc-bridge/snapshot@1", account: { id: ACCOUNT, name: "Northwind Payments" } }) },
    ui: {
      mount: (handlers) => {
        ui.handlers = handlers;
        return ui;
      },
    },
  });
  load("arc/harness-apply.js");
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  try {
    load("arc/arc-content.js");
  } finally {
    globalThis.setInterval = realInterval;
  }
  return { NS, ui, calls, session, linkPosts: () => calls.filter((c) => c.path.endsWith("/link")) };
}

describe("arc-content link and apply", () => {
  afterEach(() => {
    delete globalThis.chrome;
  });

  // @req account-sync:5.5
  it("asks before relinking an engagement linked to another account, then retries with relink:true", async () => {
    const h = contentHarness({ linkConflict: "OTHERACCT01", confirm: true });
    await h.NS.app.open();
    await h.ui.handlers.onLink(ENGAGEMENT);
    expect(h.ui.confirmText).toHaveBeenCalledTimes(1);
    expect(h.ui.confirmText.mock.calls[0][1]).toBe("This engagement is linked to OTHERACCT01. Relink to " + ACCOUNT + "?");
    const posts = h.linkPosts();
    expect(posts).toHaveLength(2);
    expect(posts[0].body.relink).toBeUndefined();
    expect(posts[1].body).toMatchObject({ accountId: ACCOUNT, relink: true });
    expect(h.NS.app.state.engagement.id).toBe(ENGAGEMENT);
  });

  // @req account-sync:5.5
  it("keeps the existing link when the engineer cancels the relink", async () => {
    const h = contentHarness({ linkConflict: "OTHERACCT01", confirm: false });
    await h.NS.app.open();
    await h.ui.handlers.onLink(ENGAGEMENT);
    expect(h.linkPosts()).toHaveLength(1);
    expect(h.NS.app.state.engagement).toBeNull();
    expect(h.calls.some((c) => c.path === "/api/bridge/v1/reconcile")).toBe(false);
  });

  // @req account-sync:5.5
  it("links without a confirm when Arc does not report a conflict", async () => {
    const h = contentHarness();
    await h.NS.app.open();
    await h.ui.handlers.onLink(ENGAGEMENT);
    expect(h.ui.confirmText).not.toHaveBeenCalled();
    expect(h.linkPosts()).toHaveLength(1);
  });

  // @req account-sync:4.1
  it("refuses apply-all on a wrong-account report: no confirm, no Harness call, an error toast", async () => {
    const h = contentHarness({ reconcileReport: report([WRONG_ACCOUNT]) });
    await h.NS.app.open();
    await h.ui.handlers.onLink(ENGAGEMENT);
    await h.ui.handlers.onApplyAll();
    await h.ui.handlers.onApply([FREEZE_ITEM]);
    expect(h.ui.confirmApply).not.toHaveBeenCalled();
    expect(h.session.call).not.toHaveBeenCalled();
    expect(h.ui.toast).toHaveBeenCalledWith(expect.stringContaining("Apply is disabled"), true);
  });

  // @req account-sync:4.1
  it("still applies on a clean report", async () => {
    const h = contentHarness();
    await h.NS.app.open();
    await h.ui.handlers.onLink(ENGAGEMENT);
    await h.ui.handlers.onApplyAll();
    expect(h.ui.confirmApply).toHaveBeenCalledTimes(1);
    expect(h.session.call).toHaveBeenCalledWith("POST", "/ng/api/freeze", expect.anything());
  });
});

// ------------------------------------------------------------------ advisor audit + Update Arc

const CONFIRM_P = { id: "confirm:pl.pl_user_groups", kind: "confirm", module: "pl", questionId: "pl_user_groups", questionLabel: "User groups", title: 'Mark "User groups" done', detail: "3 of 3 match", itemIds: [] };
const ROW_P = { id: "add-row:pl.pl_user_groups:user-group:/sre", kind: "add-row", module: "pl", questionId: "pl_user_groups", questionLabel: "User groups", title: "Add user group sre", detail: "", itemIds: [], row: { name: "sre" } };

describe("advisor audit", () => {
  beforeEach(async () => {
    freshNamespace();
    load("arc/advisor-rubric.js");
    load("arc/advisor-audit.js");
  });

  // @req account-sync:10.1
  it("summarises the advisor scan with the advisor's rubric, weights and bounds", async () => {
    const { simAdvisorScan } = await import("./sim-advisor-scan.mjs");
    const audit = globalThis.ArcBridge.audit.build(ENGAGEMENT, ACCOUNT, simAdvisorScan(Date.parse("2026-11-24T10:00:00Z")));
    expect(audit).toMatchObject({ schema: "arc-bridge/advisor-audit@1", engagementId: ENGAGEMENT, accountId: ACCOUNT, scannedAt: "2026-11-24T10:00:00.000Z" });
    const guard = audit.categories.find((c) => c.key === "guardrails");
    expect(guard).toMatchObject({ label: "Enterprise Guardrails", score: 39 });
    expect(guard.checks).toHaveLength(8);
    expect(audit.score).toBeGreaterThan(0);
    expect(audit.score).toBeLessThan(100);
    expect(audit.initiatives.map((i) => i.severity)).toEqual(["critical", "high", "medium"]);
    expect(audit.goingWell).toContain("Pipelines use templates not inline YAML");
    expect(audit.dora).toEqual({ deploymentFrequency: "1.2/day", leadTime: "5.5 h (p50)", changeFailureRate: "14%" });
    expect(audit.counts).toMatchObject({ pipelines: 9, projects: 4 });
  });

  // @req account-sync:10.1
  it("returns null without a scan, or for a scan of another account", async () => {
    const { simAdvisorScan } = await import("./sim-advisor-scan.mjs");
    expect(globalThis.ArcBridge.audit.build(ENGAGEMENT, ACCOUNT, null)).toBeNull();
    expect(globalThis.ArcBridge.audit.build(ENGAGEMENT, "OTHERACCT01", simAdvisorScan())).toBeNull();
  });
});

describe("arc-content Update Arc", () => {
  afterEach(() => {
    delete globalThis.chrome;
    localStorage.clear();
  });

  function syncHarness() {
    let applied = false;
    const routes = (req) => {
      if (req.path.endsWith("/writeback") && req.method === "GET") return { ok: true, status: 200, data: { proposals: [CONFIRM_P, ROW_P] } };
      if (req.path.endsWith("/writeback") && req.method === "POST") {
        applied = true;
        return { ok: true, status: 200, data: { applied: [CONFIRM_P], skipped: [], report: report([], []), proposals: [ROW_P] } };
      }
      if (req.path === "/api/bridge/v1/audit") return { ok: true, status: 200, data: { audit: req.body.audit } };
      return null;
    };
    return { h: contentHarness({ routes }), applied: () => applied };
  }

  // @req account-sync:9.5, 10.1
  it("after a scan posts the advisor audit and lists the proposals, all selected", async () => {
    const { simAdvisorScan } = await import("./sim-advisor-scan.mjs");
    localStorage.setItem("ha_last_scan_v1", JSON.stringify(simAdvisorScan()));
    const { h } = syncHarness();
    h.NS.rubric = undefined;
    load("arc/advisor-rubric.js");
    load("arc/advisor-audit.js");
    await h.NS.app.open();
    await h.ui.handlers.onLink(ENGAGEMENT);
    const audits = h.calls.filter((c) => c.path === "/api/bridge/v1/audit");
    expect(audits).toHaveLength(1);
    expect(audits[0].body).toMatchObject({ engagementId: ENGAGEMENT, audit: { accountId: ACCOUNT } });
    const st = h.NS.app.state;
    expect(st.auditSent).toBe(true);
    expect(st.writeback.proposals.map((p) => p.id)).toEqual([CONFIRM_P.id, ROW_P.id]);
    expect([...st.writeback.selected]).toEqual([CONFIRM_P.id, ROW_P.id]);
  });

  // @req account-sync:9.5
  it("writes only the selected proposals and shows the fresh report", async () => {
    const { h } = syncHarness();
    await h.NS.app.open();
    await h.ui.handlers.onLink(ENGAGEMENT);
    expect(h.calls.some((c) => c.path === "/api/bridge/v1/audit")).toBe(false);
    h.ui.handlers.onWbToggle(ROW_P.id);
    await h.ui.handlers.onWbApply();
    const post = h.calls.find((c) => c.path.endsWith("/writeback") && c.method === "POST");
    expect(post.body).toEqual({ proposalIds: [CONFIRM_P.id] });
    const st = h.NS.app.state;
    expect(st.writeback.result).toEqual({ applied: 1, skipped: 0 });
    expect(st.writeback.proposals).toEqual([ROW_P]);
    expect(st.report.items).toEqual([]);
    expect(h.ui.toast).toHaveBeenCalledWith(expect.stringContaining("Arc updated"));
  });
});

// ------------------------------------------------------------------ arc-ui.js

function mountUi() {
  let shadow = null;
  const original = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    shadow = original.call(this, { ...init, mode: "open" });
    return shadow;
  };
  const NS = freshNamespace({});
  const handlers = new Proxy({}, { get: () => () => undefined });
  let ui;
  try {
    load("arc/harness-apply.js");
    load("arc/arc-ui.js");
    ui = NS.ui.mount(handlers);
  } finally {
    Element.prototype.attachShadow = original;
  }
  return { ui, root: () => shadow };
}

function uiState(r) {
  return {
    open: true,
    phase: "report",
    arc: { connected: true, checked: true, url: "http://localhost:3000" },
    account: { id: ACCOUNT, name: "Northwind Payments" },
    engagement: { id: ENGAGEMENT, name: "Northwind Payments" },
    report: r,
    filter: "all",
    expanded: new Set([FREEZE_ITEM.id]),
    collapsed: new Set(),
    busy: null,
    log: [],
  };
}

const buttons = (root) => [...root.querySelectorAll("button")];

describe("arc-ui wrong-account banner and confirms", () => {
  afterEach(() => {
    document.getElementById("arc-bridge-host")?.remove();
  });

  // @req account-sync:4.1
  it("shows a banner and disables every apply control on a wrong-account report", () => {
    const { ui, root } = mountUi();
    ui.render(uiState(report([WRONG_ACCOUNT])));
    const banner = root().querySelector(".banner");
    expect(banner?.textContent).toContain("Apply is disabled: " + WRONG_ACCOUNT.title);
    expect(banner?.textContent).toContain(WRONG_ACCOUNT.detail);
    const applyAll = buttons(root()).find((b) => b.textContent.includes("Apply all safe"));
    expect(applyAll?.textContent).toContain("(0)");
    expect(applyAll?.hasAttribute("disabled")).toBe(true);
    expect(buttons(root()).some((b) => b.textContent.includes("Do it in Harness"))).toBe(false);
  });

  // @req account-sync:2.5
  it("lists pending-answer resources apart from unplanned ones, naming the question", () => {
    const { ui, root } = mountUi();
    const pendingRow = { kind: "connector", identifier: "old_dockerhub", name: "old_dockerhub", scopeLabel: "account", itemId: "platform:needs-answer:pl_artifact_registries", questionId: "pl_artifact_registries" };
    const r = { ...report([]), unplanned: [{ kind: "project", identifier: "sandbox_tmp", name: "sandbox_tmp", scopeLabel: "Payments" }], pendingAnswer: [pendingRow] };
    ui.render({ ...uiState(r), filter: "unplanned" });
    const pending = root().querySelector("[data-testid='arc-pending-answer']");
    expect(pending?.textContent).toContain("Waiting on an Arc answer (1)");
    expect(pending?.textContent).toContain("waits on pl_artifact_registries");
    expect(pending?.textContent).not.toContain("sandbox_tmp");
    expect(root().textContent).toContain("In the account but not in Arc");
  });

  // @req account-sync:4.1
  it("keeps the apply controls on a clean report", () => {
    const { ui, root } = mountUi();
    ui.render(uiState(report([])));
    expect(root().querySelector(".banner")).toBeNull();
    expect(buttons(root()).some((b) => b.textContent.includes("Do it in Harness"))).toBe(true);
  });

  // @req account-sync:3.1
  it("shows the freeze window's description (window and status) in the apply confirm", async () => {
    const { ui, root } = mountUi();
    const req = globalThis.ArcBridge.apply.describe(FREEZE_ITEM.recipe);
    const pending = ui.confirmApply([{ item: FREEZE_ITEM, title: FREEZE_ITEM.title, req }]);
    expect(root().querySelector(".recipe-note")?.textContent).toBe(FREEZE_ITEM.recipe.description);
    buttons(root()).find((b) => b.textContent === "Cancel").click();
    await expect(pending).resolves.toBe(false);
  });

  // @req account-sync:5.5
  it("resolves the relink confirm true only on the confirm button", async () => {
    const { ui, root } = mountUi();
    const yes = ui.confirmText("Engagement already linked", "This engagement is linked to X. Relink to Y?", "Relink to Y");
    expect(root().textContent).toContain("This engagement is linked to X. Relink to Y?");
    buttons(root()).find((b) => b.textContent === "Relink to Y").click();
    await expect(yes).resolves.toBe(true);
    const no = ui.confirmText("Engagement already linked", "msg", "Relink to Y");
    buttons(root()).find((b) => b.textContent === "Cancel").click();
    await expect(no).resolves.toBe(false);
  });
});

// ------------------------------------------------------------------ arc-origin.js

describe("arc-origin host permission", () => {
  beforeEach(() => {
    delete globalThis.ArcOrigin;
    delete globalThis.ArcGas;
    load("arc/arc-gas.js");
    load("arc-origin.js");
  });

  // @req account-sync:5.1
  it("needs a grant only for https Arc origins that are not localhost", () => {
    const O = globalThis.ArcOrigin;
    expect(O.needsGrant("https://arc.example.com/some/path")).toBe(true);
    expect(O.needsGrant("http://localhost:3000")).toBe(false);
    expect(O.needsGrant("https://localhost:3443")).toBe(false);
    expect(O.needsGrant("https://127.0.0.1:3443")).toBe(false);
    expect(O.needsGrant("http://arc.example.com")).toBe(false);
    expect(O.needsGrant("not a url")).toBe(false);
  });

  // @req account-sync:5.1
  it("requests the origin pattern synchronously, and skips the request for a local Arc", async () => {
    const O = globalThis.ArcOrigin;
    const perms = { request: vi.fn(async () => true), contains: vi.fn(async () => false) };
    const pending = O.request(perms, "https://arc.example.com/");
    expect(perms.request).toHaveBeenCalledWith({ origins: ["https://arc.example.com/*"] });
    await expect(pending).resolves.toBe(true);
    perms.request.mockClear();
    await expect(O.request(perms, "http://localhost:3000")).resolves.toBe(true);
    expect(perms.request).not.toHaveBeenCalled();
    await expect(O.has(perms, "https://arc.example.com")).resolves.toBe(false);
  });

  it("asks for both Apps Script hosts for a GAS web app URL and keeps its full path", async () => {
    const O = globalThis.ArcOrigin;
    const url = "https://script.google.com/a/macros/harness.io/s/AKfyc_x-1/dev";
    expect(O.normalize(url + "?e=1#x")).toBe(url);
    expect(O.needsGrant(url)).toBe(true);
    const perms = { request: vi.fn(async () => true), contains: vi.fn(async () => true) };
    await expect(O.request(perms, url)).resolves.toBe(true);
    expect(perms.request).toHaveBeenCalledWith({ origins: ["https://script.google.com/*", "https://script.googleusercontent.com/*"] });
  });
});

// ------------------------------------------------------------------ simulator

describe("simulated account", () => {
  // @req account-sync:4.8
  it("answers audit streaming with a 403 that names core_streamingDestination_view", () => {
    expect(initialAccount().forbidden["/audit/api/streaming-destinations"]).toContain("core_streamingDestination_view");
  });

  // @req account-sync:4.8
  it("ships a sample snapshot whose audit streaming scan error names the same permission", () => {
    const sample = JSON.parse(readFileSync(join(ROOT, "dev", "sample-snapshot.json"), "utf8"));
    const err = sample.errors.find((e) => e.area === "auditStreaming");
    expect(err?.status).toBe(403);
    expect(err?.message).toContain("core_streamingDestination_view");
  });
});

// ------------------------------------------------------------------ arc-notify.js

describe("arc-notify Kantata and Slack send", () => {
  const HOOK = "https://hooks.slack.com/services/TSIM00000/BSIM00000/simulatedwebhook";
  const customer = { name: "Northwind Payments", harnessAccountId: ACCOUNT, kantataWorkspaceId: "48213907", slackWebhook: HOOK };

  function storage(values) {
    return { get: async (keys) => Object.fromEntries(keys.filter((k) => k in values).map((k) => [k, values[k]])) };
  }
  function companion(cust = customer, token = "tok-123") {
    return { v: 2, customers: { northwind: cust }, config: { global: { kantataToken: token } } };
  }
  function fetchSpy() {
    return vi.fn(async () => ({ ok: true, status: 200, text: async () => "ok" }));
  }
  beforeEach(() => {
    delete globalThis.ArcNotify;
    load("arc/arc-notify.js");
  });

  // @req delivery-tracker:6.2
  it("describes the targets by Harness account id without exposing the token", async () => {
    const info = await globalThis.ArcNotify.describe(storage({ haCompanion: companion() }), ACCOUNT);
    expect(info).toMatchObject({ customer: "Northwind Payments", kantata: true, workspaceId: "48213907", slack: true, simulated: false });
    expect(JSON.stringify(info)).not.toContain("tok-123");
  });

  // @req delivery-tracker:6.3
  it("marks each story completed at 100%, posts to the project, then posts to Slack", async () => {
    const fetch = fetchSpy();
    const res = await globalThis.ArcNotify.send(
      { accountId: ACCOUNT, stories: [{ storyId: "70001", title: "RBAC" }, { storyId: "bad id" }], kantataPost: "Done", slackText: "Hey team" },
      { storage: storage({ haCompanion: companion() }), fetch },
    );
    expect(res.ok).toBe(true);
    expect(res.results.map((r) => r.id)).toEqual(["story:70001", "post", "slack"]);
    const [storyUrl, storyInit] = fetch.mock.calls[0];
    expect(storyUrl).toBe("https://api.mavenlink.com/api/v1/stories/70001.json");
    expect(storyInit).toMatchObject({ method: "PUT", credentials: "omit" });
    expect(storyInit.headers.Authorization).toBe("Bearer tok-123");
    expect(JSON.parse(storyInit.body)).toEqual({ story: { state: "completed", percentage_complete: 100 } });
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ posts: [{ workspace_id: "48213907", message: "Done" }] });
    expect(fetch.mock.calls[2][0]).toBe(HOOK);
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ text: "Hey team" });
  });

  // @req delivery-tracker:6.3
  it("skips the Kantata steps without a token and the Slack step without a valid webhook", async () => {
    const fetch = fetchSpy();
    const res = await globalThis.ArcNotify.send(
      { accountId: ACCOUNT, stories: [{ storyId: "70001" }], kantataPost: "Done", slackText: "Hey" },
      { storage: storage({ haCompanion: companion({ ...customer, slackWebhook: "https://evil.example/hook" }, "") }), fetch },
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(res.ok).toBe(false);
    expect(res.results.every((r) => r.skipped)).toBe(true);
    expect(res.results[0].error).toBe("No Kantata token in Call Companion setup");
    expect(res.results[2].error).toBe("The Slack webhook does not look like hooks.slack.com");
  });

  // @req delivery-tracker:6.2
  it("honours a simulator endpoint override only on localhost", async () => {
    const fetch = fetchSpy();
    const local = { kantata: "http://localhost:4600/__sim/kantata/api/v1", slack: "http://localhost:4600/__sim/slack" };
    await globalThis.ArcNotify.send({ accountId: ACCOUNT, storyIds: ["7"], slackText: "Hi" }, { storage: storage({ haCompanion: companion(), arcNotifyEndpoints: local }), fetch });
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      "http://localhost:4600/__sim/kantata/api/v1/stories/7.json",
      "http://localhost:4600/__sim/slack/services/TSIM00000/BSIM00000/simulatedwebhook",
    ]);
    fetch.mockClear();
    const remote = { kantata: "https://attacker.example/api", slack: "https://attacker.example/slack" };
    await globalThis.ArcNotify.send({ accountId: ACCOUNT, storyIds: ["7"], slackText: "Hi" }, { storage: storage({ haCompanion: companion(), arcNotifyEndpoints: remote }), fetch });
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(["https://api.mavenlink.com/api/v1/stories/7.json", HOOK]);
  });
});

// ------------------------------------------------------------------ arc-tracker.js

describe("arc-tracker card", () => {
  const PROPOSAL = {
    id: "tracker:platform:r1:Status",
    sectionId: "platform",
    sectionTitle: "Platform",
    rowId: "r1",
    rowLabel: "RBAC user groups",
    column: "Status",
    from: "In Progress",
    to: "Complete",
    evidence: "2 user groups, 1 role binding",
    completes: true,
    kantataStoryId: "70002",
  };
  const NOTIFY = {
    customerName: "Northwind Payments",
    slackText: "RBAC is done in account " + ACCOUNT,
    kantataPost: "RBAC → Complete",
    completedStories: [{ storyId: "70002", title: "RBAC user groups" }],
    items: [],
  };

  function trackerCtx() {
    delete globalThis.ArcBridge;
    load("arc/arc-tracker.js");
    const arc = vi.fn(async (method) =>
      method === "GET" ? { proposals: [PROPOSAL] } : { applied: [PROPOSAL], skipped: [], proposals: [], notify: NOTIFY },
    );
    const bg = vi.fn(async (m) =>
      m.type === "arc-notify-targets"
        ? { customer: "Northwind Payments", kantata: true, workspaceId: "48213907", slack: true, simulated: true }
        : { ok: true, results: [{ id: "story:70002", label: "Mark story completed", ok: true }], at: "2026-11-24T10:00:00.000Z" },
    );
    const ctx = { state: { engagement: { id: ENGAGEMENT }, account: { id: ACCOUNT }, busy: null, log: [] }, arc, bg, render: vi.fn(), toast: vi.fn() };
    return { T: globalThis.ArcBridge.tracker, ctx, arc, bg };
  }

  // @req delivery-tracker:6.1
  it("loads the proposals all selected, applies them and keeps the notify draft with its targets", async () => {
    const { T, ctx, arc, bg } = trackerCtx();
    await T.load(ctx);
    expect([...ctx.state.tracker.selected]).toEqual([PROPOSAL.id]);
    const H = T.handlers(ctx);
    await H.onTrApply();
    expect(arc).toHaveBeenLastCalledWith("POST", "/api/bridge/v1/sync/" + ENGAGEMENT + "/tracker", { proposalIds: [PROPOSAL.id] });
    expect(ctx.state.tracker.notify).toMatchObject({ slackText: NOTIFY.slackText, stories: NOTIFY.completedStories });
    expect(bg).toHaveBeenCalledWith({ type: "arc-notify-targets", accountId: ACCOUNT });
    expect(ctx.state.tracker.targets.kantata).toBe(true);
    expect(bg.mock.calls.some((c) => c[0].type === "arc-notify-send")).toBe(false);
  });

  // @req delivery-tracker:6.2
  it("sends the edited draft only when Send is pressed, and logs each outcome", async () => {
    const { T, ctx, bg } = trackerCtx();
    await T.load(ctx);
    const H = T.handlers(ctx);
    await H.onTrApply();
    H.onTrEdit("slackText", "Edited message");
    await H.onTrSend();
    const send = bg.mock.calls.find((c) => c[0].type === "arc-notify-send")[0];
    expect(send).toMatchObject({ accountId: ACCOUNT, slackText: "Edited message", kantataPost: NOTIFY.kantataPost, stories: NOTIFY.completedStories });
    expect(ctx.state.tracker.sent.ok).toBe(true);
    expect(ctx.state.log[0]).toMatchObject({ outcome: "created", title: "Mark story completed" });
  });

  // @req delivery-tracker:6.1
  it("does not apply when nothing is selected", async () => {
    const { T, ctx, arc } = trackerCtx();
    await T.load(ctx);
    const H = T.handlers(ctx);
    H.onTrAll(false);
    await H.onTrApply();
    expect(arc).toHaveBeenCalledTimes(1);
  });
});
