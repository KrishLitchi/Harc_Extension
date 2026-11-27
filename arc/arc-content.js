// Arc Bridge — orchestrator (ISOLATED-world content script).
//
// Loaded on every Harness page (and injected on demand for self-managed origins). It keeps
// a small "Arc" pill on account pages so the IE always sees whether the account matches the
// Arc engagement, and opens the full Arc Sync panel on click or from the toolbar popup.
//
//   Harness tab ──(session cookie, same-origin /gateway)──▶ Harness API   (read + guarded create)
//   Harness tab ──chrome.runtime──▶ background.js ──HTTP──▶ Arc /api/bridge/v1/*  (plan, reconcile, AI)
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.app) return;

  const VERSION = (() => {
    try {
      return chrome.runtime.getManifest().version;
    } catch (e) {
      return "dev";
    }
  })();

  function bg(msg) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          const le = chrome.runtime.lastError;
          if (le) return reject(new Error(le.message));
          return resolve(res);
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  async function arc(method, path, body) {
    const res = await bg({ type: "arc-api", method, path, body });
    if (!res) throw new Error("The extension background did not answer — reload the extension.");
    if (!res.ok) {
      const e = new Error(res.error || "Arc returned HTTP " + res.status);
      e.status = res.status;
      e.data = res.data || null;
      throw e;
    }
    return res.data;
  }

  const state = {
    open: false,
    phase: "connecting",
    arc: { url: "http://localhost:3000", connected: false, checked: false, ai: false },
    account: { id: null, name: null, origin: location.origin },
    engagement: null,
    engagements: [],
    search: "",
    progress: [],
    report: null,
    filter: "todo",
    expanded: new Set(),
    collapsed: new Set(),
    busy: null,
    error: null,
    log: [],
    pill: null,
    writeback: null,
    tracker: null,
    calls: null,
    audit: null,
    auditSent: false,
    pillDismissed: false,
  };

  let ui = null;
  const render = () => ui && ui.render(state);
  const trackerCtx = { state, arc, bg, render, toast: (m, bad) => ui && ui.toast && ui.toast(m, bad) };

  function ensureUi() {
    if (ui) return;
    ui = NS.ui.mount({
      onClose: () => {
        state.open = false;
        render();
      },
      onOpen: () => open(),
      onRescan: () => scan(),
      onRetry: () => connect(),
      onSettings: () => bg({ type: "arc-open-options" }),
      onSearch: (q) => {
        state.search = q;
        render();
      },
      onLink: (id) => link(id),
      onFilter: (f) => {
        state.filter = f;
        render();
      },
      onToggle: (id) => {
        if (state.expanded.has(id)) state.expanded.delete(id);
        else state.expanded.add(id);
        render();
      },
      onCollapse: (id) => {
        if (state.collapsed.has(id)) state.collapsed.delete(id);
        else state.collapsed.add(id);
        render();
      },
      onWbToggle: (id) => {
        const sel = state.writeback && state.writeback.selected;
        if (!sel) return;
        if (sel.has(id)) sel.delete(id);
        else sel.add(id);
        render();
      },
      onWbAll: (on) => {
        if (!state.writeback) return;
        state.writeback.selected = new Set(on ? state.writeback.proposals.map((p) => p.id) : []);
        render();
      },
      onWbApply: () => writeback(),
      ...(NS.tracker ? NS.tracker.handlers(trackerCtx) : {}),
      ...(NS.calls ? NS.calls.handlers(trackerCtx) : {}),
      onApply: (items) => applyItems(items),
      onApplyAll: () => applyItems((state.report.items || []).filter((i) => i.applyable && i.status === "missing")),
      onAdvise: (target) => advise(target),
      onStatus: (fmt) => statusUpdate(fmt),
      onOpenLink: (href) => window.open(/^https?:/.test(href) ? href : location.origin + href, "_blank", "noopener"),
      onOpenArc: (src) => openArc(src),
      onDismissPill: () => {
        state.pillDismissed = true;
        render();
      },
    });
  }

  // ---------------------------------------------------------------- connection + link

  async function ping() {
    const cfg = await bg({ type: "arc-config" });
    if (cfg && cfg.url) state.arc.url = cfg.url;
    try {
      const p = await arc("GET", "/api/bridge/v1/ping");
      state.arc.connected = true;
      state.arc.ai = Boolean(p && p.aiAvailable);
      state.arc.version = p && p.version;
    } catch (e) {
      state.arc.connected = false;
      state.error = e.message;
    }
    state.arc.checked = true;
    return state.arc.connected;
  }

  async function connect() {
    state.phase = "connecting";
    state.error = null;
    render();
    if (!(await ping())) {
      state.phase = "offline";
      render();
      return;
    }
    const acct = NS.session.accountIdFromUrl();
    if (!acct) {
      state.phase = "error";
      state.error = "Open a page inside a Harness account (the URL contains /account/<id>/).";
      render();
      return;
    }
    state.account.id = acct;
    try {
      const res = await arc("GET", "/api/bridge/v1/engagements?accountId=" + encodeURIComponent(acct));
      state.engagements = res.engagements || [];
      if (res.linked) {
        state.engagement = state.engagements.find((e) => e.id === res.linked) || { id: res.linked, name: res.linked };
        await scan();
      } else {
        state.phase = "link";
        render();
      }
    } catch (e) {
      fail(e);
    }
  }

  function postLink(id, relink) {
    const body = { accountId: state.account.id, accountName: state.account.name, origin: location.origin };
    if (relink) body.relink = true;
    return arc("POST", "/api/bridge/v1/engagements/" + encodeURIComponent(id) + "/link", body);
  }

  // A 409 linked-elsewhere means the engagement already belongs to another Harness account: relink
  // only after the engineer confirms, never silently (account-sync 5.5).
  async function link(id) {
    const e = state.engagements.find((x) => x.id === id) || { id, name: id };
    try {
      try {
        await postLink(id, false);
      } catch (err) {
        const other = NS.apply.linkConflict(err);
        if (other === null) throw err;
        const ok = await ui.confirmText(
          "Engagement already linked",
          "This engagement is linked to " + other + ". Relink to " + state.account.id + "?",
          "Relink to " + state.account.id,
        );
        if (!ok) {
          ui.toast("Kept the link to " + other);
          return;
        }
        await postLink(id, true);
      }
      state.engagement = e;
      ui.toast("Linked to " + e.name);
      await scan();
    } catch (err) {
      fail(err);
    }
  }

  // ---------------------------------------------------------------- scan + reconcile

  async function scan() {
    if (!state.engagement) return connect();
    state.phase = "scanning";
    state.progress = [];
    state.error = null;
    render();
    try {
      const snap = await NS.inventory.collect(VERSION, (label) => {
        state.progress.forEach((p) => (p.done = true));
        state.progress.push({ label, done: false });
        render();
      });
      state.progress.forEach((p) => (p.done = true));
      state.progress.push({ label: "Comparing with the Arc plan", done: false });
      render();
      state.account.name = snap.account.name || state.account.name;
      const res = await arc("POST", "/api/bridge/v1/reconcile", { engagementId: state.engagement.id, snapshot: snap });
      state.report = res.report;
      NS.apply.guard(state.report);
      state.phase = "report";
      if (!state.report.items.some((i) => i.status !== "done")) state.filter = "all";
      updatePill();
      render();
      await syncAdvisor();
      bg({
        type: "arc-cache",
        accountId: state.account.id,
        entry: { engagement: { id: state.engagement.id, name: state.engagement.name }, summary: state.report.summary, at: new Date().toISOString() },
      }).catch(() => {});
    } catch (e) {
      fail(e);
    }
  }

  // ---------------------------------------------------------------- account → Arc

  function showProposals(proposals, blocked, result) {
    state.writeback = { proposals: proposals || [], selected: new Set((proposals || []).map((p) => p.id)), blocked, result: result || null, error: null };
  }

  /** After a reconcile: send the advisor audit (best effort) and load what the scan can write back. */
  async function syncAdvisor() {
    const id = state.engagement.id;
    state.audit = NS.audit ? NS.audit.build(id, state.account.id) : null;
    state.auditSent = false;
    const jobs = [arc("GET", "/api/bridge/v1/sync/" + encodeURIComponent(id) + "/writeback")];
    if (state.audit) jobs.push(arc("POST", "/api/bridge/v1/audit", { engagementId: id, audit: state.audit }));
    const tracker = Promise.all([NS.tracker ? NS.tracker.load(trackerCtx) : null, NS.calls ? NS.calls.load(trackerCtx) : null]);
    const [preview, posted] = await Promise.allSettled(jobs);
    await tracker;
    if (preview.status === "fulfilled") showProposals(preview.value.proposals, preview.value.blocked);
    else state.writeback = { proposals: [], selected: new Set(), error: "Could not load Update Arc: " + ((preview.reason && preview.reason.message) || preview.reason) };
    if (posted && posted.status === "fulfilled") {
      state.audit = posted.value.audit || state.audit;
      state.auditSent = true;
    }
    render();
  }

  async function writeback() {
    const wb = state.writeback;
    const ids = wb ? wb.proposals.filter((p) => wb.selected.has(p.id)).map((p) => p.id) : [];
    if (!ids.length || state.busy) return;
    state.busy = "writeback";
    wb.error = null;
    render();
    try {
      const res = await arc("POST", "/api/bridge/v1/sync/" + encodeURIComponent(state.engagement.id) + "/writeback", { proposalIds: ids });
      showProposals(res.proposals, undefined, { applied: res.applied.length, skipped: res.skipped.length });
      state.report = res.report;
      NS.apply.guard(state.report);
      updatePill();
      state.log.unshift({ at: new Date().toISOString(), outcome: "created", title: "Updated Arc discovery", detail: res.applied.length + " answer change(s)" });
      ui && ui.toast && ui.toast("Arc updated — " + res.applied.length + " answer change(s)");
    } catch (e) {
      wb.error = "Could not update Arc: " + ((e && e.message) || e);
    }
    state.busy = null;
    render();
  }

  function fail(e) {
    state.phase = state.arc.connected ? "error" : "offline";
    state.error = (e && e.message) || String(e);
    render();
  }

  // ---------------------------------------------------------------- apply

  async function applyItems(items) {
    // Wrong account (account-sync 4.1): nothing is applied, whatever the items say.
    const blocking = NS.apply.guard(state.report);
    if (blocking) {
      ui.toast("Apply is disabled: " + (blocking.title || "this is not the linked Harness account"), true);
      return;
    }
    const ordered = NS.apply.order(items.filter((i) => i.applyable && i.recipe));
    const entries = [];
    const blocked = [];
    ordered.forEach((item) => {
      const problems = NS.apply.validate(item.recipe);
      if (problems.length) blocked.push({ item, problems });
      else entries.push({ item, title: item.title, req: NS.apply.describe(item.recipe) });
    });
    if (blocked.length) ui.toast("Blocked " + blocked.length + " unsafe request(s): " + blocked[0].problems[0], true);
    if (!entries.length) return;
    const ok = await ui.confirmApply(entries);
    if (!ok) return;
    state.busy = "apply";
    render();
    const failed = new Set();
    for (const e of entries) {
      const parentFailed = (e.item.dependsOn || []).some((d) => failed.has(d));
      const result = parentFailed
        ? { ok: false, outcome: "skipped", status: 0, error: "Skipped — a prerequisite failed" }
        : await NS.apply.execute(e.item.recipe);
      if (!result.ok) failed.add(e.item.id);
      state.log.unshift({
        at: new Date().toISOString(),
        title: e.title,
        outcome: result.ok ? result.outcome : "failed",
        detail: result.ok ? (result.outcome === "already-exists" ? "already existed" : "created") : result.error,
      });
      render();
      arc("POST", "/api/bridge/v1/actions", {
        engagementId: state.engagement.id,
        accountId: state.account.id,
        itemId: e.item.id,
        title: e.title,
        request: { method: e.req.method, path: e.req.path, query: e.req.query },
        result,
      }).catch(() => {});
    }
    state.busy = null;
    const created = entries.length - failed.size;
    ui.toast(created + " of " + entries.length + " applied" + (failed.size ? " · " + failed.size + " failed (see activity)" : ""), failed.size > 0);
    await scan();
  }

  // ---------------------------------------------------------------- AI + status

  function advise(target) {
    const body = { engagementId: state.engagement && state.engagement.id, kind: target.kind };
    let title = "Arc AI";
    if (target.kind === "item") {
      body.itemId = target.item.id;
      title = "Why: " + target.item.title;
    } else if (target.kind === "flag") {
      body.flagId = target.flag.id;
      title = "Red flag: " + target.flag.title;
    } else {
      title = "What should I do next on this account?";
    }
    ui.adviceDialog(title, () => arc("POST", "/api/bridge/v1/advise", body));
  }

  function statusUpdate(fmt) {
    const id = state.engagement && state.engagement.id;
    ui.statusDialog(fmt, (f) =>
      arc("GET", "/api/bridge/v1/status-report?engagementId=" + encodeURIComponent(id) + "&format=" + encodeURIComponent(f)).then((r) => r.text),
    );
  }

  function openArc(src) {
    const link = (src && src.arcLink) || (state.engagement && state.engagement.arcLink) || "/";
    bg({ type: "arc-open-tab", path: link }).catch(() => {});
  }

  // ---------------------------------------------------------------- pill (always-on status)

  function updatePill() {
    const s = state.report && state.report.summary;
    if (s && state.engagement) {
      state.pill = {
        connected: true,
        percentComplete: s.percentComplete,
        text: "Arc · " + state.engagement.name + " · " + s.percentComplete + "% matches" + (s.redFlags ? " · " + s.redFlags + " ⚑" : ""),
      };
    }
  }

  async function refreshPill() {
    const acct = NS.session.accountIdFromUrl();
    if (!acct) {
      state.pill = null;
      return render();
    }
    let cached = null;
    try {
      const c = await bg({ type: "arc-cached", accountId: acct });
      cached = c && c.entry;
    } catch (e) {
      cached = null;
    }
    if (cached && cached.summary) {
      ensureUi();
      state.pill = {
        connected: true,
        percentComplete: cached.summary.percentComplete,
        text: "Arc · " + cached.engagement.name + " · " + cached.summary.percentComplete + "% matches" + (cached.summary.redFlags ? " · " + cached.summary.redFlags + " ⚑" : ""),
      };
      render();
    }
    // Confirm with Arc (link may have changed, or another IE synced since).
    try {
      if (!(await ping())) return undefined;
      const res = await arc("GET", "/api/bridge/v1/engagements?accountId=" + encodeURIComponent(acct));
      const linked = res.linked && (res.engagements || []).find((e) => e.id === res.linked);
      ensureUi();
      if (linked) {
        const ls = linked.lastSync;
        state.pill = {
          connected: true,
          percentComplete: ls ? ls.percentComplete : null,
          text: "Arc · " + linked.name + (ls ? " · " + ls.percentComplete + "% matches" + (ls.redFlags ? " · " + ls.redFlags + " ⚑" : "") : " · not scanned yet"),
        };
      } else {
        state.pill = { connected: true, percentComplete: null, text: "Arc · link this account" };
      }
      render();
    } catch (e) {
      /* Arc offline: keep the cached pill */
    }
    return undefined;
  }

  // ---------------------------------------------------------------- entry points

  async function open() {
    ensureUi();
    state.open = true;
    state.pillDismissed = false;
    const acct = NS.session.accountIdFromUrl();
    if (acct && state.account.id && acct !== state.account.id) resetForAccount();
    render();
    if (state.phase === "report" && state.report) return;
    await connect();
  }

  function resetForAccount() {
    state.engagement = null;
    state.report = null;
    state.writeback = null;
    state.tracker = null;
    state.calls = null;
    state.audit = null;
    NS.apply.guard(null);
    state.phase = "connecting";
    state.log = [];
    state.expanded.clear();
    state.account = { id: null, name: null, origin: location.origin };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "arc-open") {
      open();
      sendResponse({ ok: true });
    }
    return false;
  });

  // Harness is a single-page app: watch for account switches.
  let lastAcct = NS.session.accountIdFromUrl();
  setInterval(() => {
    const now = NS.session.accountIdFromUrl();
    if (now !== lastAcct) {
      lastAcct = now;
      resetForAccount();
      state.pillDismissed = false;
      refreshPill();
    }
  }, 2500);

  NS.app = { open, state };
  if (window.top === window) refreshPill();
})();
