// Harness Call Companion — local store (v2).
//
// One object in chrome.storage.local under "haCompanion", on this machine only:
//   customers[key]  the engagement: name, Harness account, purchased modules, AE, dates, Slack, Kantata, intake answers
//   plans[key]      an optional imported HArc plan pack (intake progress, open questions, milestones)
//   calls[key]      every call of the engagement, newest first. Each call is its own record; Pause/Resume
//                   happens inside a call, and the next call is a new record.
//   current[key]    id of the call the panel is working on
//   history[key]    v1 wrap-ups kept from before calls were stored individually
//   discover[key]   the last Discover runs (rows + counts), newest first
//   config.global   your own settings: Kantata token, Claude key, default webhook, your name
//   active          the customer key shown in the panel
// key = Harness account id when known, else a slug of the customer name. Needs companion-core.js first.
(function (root) {
  "use strict";
  var KEY = "haCompanion";
  var ANY = "*";
  var MAX_HISTORY = 25, MAX_DISCOVER = 10, MAX_CALLS = 200;
  var C = root.HACore;

  function empty() { return { v: 2, customers: {}, plans: {}, calls: {}, current: {}, history: {}, discover: {}, config: { global: {} }, active: "" }; }

  // v1 kept one open call per customer and per-customer config; turn that into customers and call records.
  function migrate(s) {
    if (s && s.v === 2) {
      var base = empty();
      Object.keys(base).forEach(function (k) { if (s[k] !== undefined) base[k] = s[k]; });
      base.config.global = base.config.global || {};
      return base;
    }
    var out = empty();
    s = s || {};
    var plans = s.plans || {}, cfg = s.config || {}, calls = s.calls || {}, hist = s.history || {};
    Object.keys(plans).forEach(function (k) {
      var p = plans[k], e = (p && p.engagement) || {}, c = cfg[k] || {};
      out.plans[k] = p;
      out.customers[k] = {
        key: k, name: e.customer || k, harnessAccountId: e.harnessAccountId || (k === ANY ? "" : k), host: "",
        modules: ((p.package && p.package.modules) || []).map(function (m) { return m.code; }),
        aeName: c.aeName || e.aeName || "", aeSlackId: c.aeSlackId || e.aeSlackId || "", psEngineer: c.psEngineer || e.psEngineer || "",
        startDate: "", endDate: "", slackWebhook: c.webhook || "", slackChannelUrl: c.channelUrl || "",
        kantataWorkspaceId: "", kantataUrl: c.kantataUrl || "", answers: [], milestones: [], createdAt: new Date().toISOString()
      };
      out.history[k] = (hist[k] || []).slice(0, MAX_HISTORY);
      var old = calls[k];
      if (old && (old.notes && old.notes.length || old.startedAt || (old.agenda || []).some(function (a) { return a.status !== "open"; }))) {
        var call = upgradeCall(old, 1);
        out.calls[k] = [call];
        out.current[k] = call.id;
      }
    });
    if (s.active && out.customers[s.active]) out.active = s.active;
    return out;
  }
  function upgradeCall(old, n) {
    var seg = old.startedAt ? [{ start: old.startedAt, end: old.endedAt || "" }] : [];
    var c = newCallRecord(n, old.date);
    Object.keys(old).forEach(function (k) { if (k !== "startedAt" && k !== "endedAt") c[k] = old[k]; });
    c.segments = seg;
    c.status = !seg.length ? "planned" : old.endedAt ? "ended" : "live";
    return c;
  }

  function newCallRecord(n, date) {
    return {
      id: C.uid("call"), n: n || 1, status: "planned", date: date || C.ymd(new Date()), createdAt: new Date().toISOString(),
      segments: [], minutes: 0, minutesSource: "", milestoneId: "", attendees: [], eventTitle: "",
      agenda: [], notes: [], tldr: "", nextAgenda: null, transcript: "", timeDesc: "",
      reasons: {}, followUp: { date: "", text: "" }, milestoneUpdate: { percent: null, state: "" },
      kantata: {}, slack: {}, asks: [], final: null, finishedAt: ""
    };
  }

  function load() {
    return chrome.storage.local.get([KEY]).then(function (o) { return migrate((o && o[KEY]) || null); });
  }
  function save(s) { var o = {}; o[KEY] = s; return chrome.storage.local.set(o); }
  function update(mutator) {
    return load().then(function (s) {
      var r = mutator(s);
      return save(s).then(function () { return r; });
    });
  }

  // ------------------------------------------------------------- customers
  function slug(name) { return "c-" + String(name || "customer").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40); }
  var CUSTOMER_FIELDS = ["name", "harnessAccountId", "host", "modules", "aeName", "aeSlackId", "psEngineer", "startDate", "endDate",
    "slackWebhook", "slackChannelUrl", "kantataWorkspaceId", "kantataUrl", "answers", "milestones", "notes"];

  // Checks a customer form. Returns { ok, customer, errors }.
  function validateCustomer(input) {
    var c = {}, errors = [], str = function (v) { return typeof v === "string" ? v.trim() : ""; };
    CUSTOMER_FIELDS.forEach(function (f) { if (input[f] !== undefined) c[f] = input[f]; });
    c.name = str(c.name);
    if (!c.name) errors.push("Customer name is required.");
    ["harnessAccountId", "host", "aeName", "aeSlackId", "psEngineer", "startDate", "endDate", "slackWebhook", "slackChannelUrl", "kantataWorkspaceId", "kantataUrl", "notes"].forEach(function (f) { c[f] = str(c[f]); });
    if (c.harnessAccountId && !/^[A-Za-z0-9_-]{4,64}$/.test(c.harnessAccountId)) errors.push("Harness account id looks wrong: letters, digits, - and _ only.");
    if (c.aeSlackId && !/^[UW][A-Z0-9]{6,}$/.test(c.aeSlackId)) errors.push("AE Slack member ID starts with U or W (e.g. U012ABCDE). Leave it empty to tag by name.");
    ["startDate", "endDate"].forEach(function (f) { if (c[f] && !/^\d{4}-\d{2}-\d{2}$/.test(c[f])) errors.push(f + " must be YYYY-MM-DD."); });
    if (c.startDate && c.endDate && c.endDate < c.startDate) errors.push("End date is before the start date.");
    if (c.slackWebhook && !/^https:\/\/hooks\.slack\.com\/(services|workflows)\//.test(c.slackWebhook)) errors.push("Slack webhook must start with https://hooks.slack.com/services/ or /workflows/.");
    if (c.kantataWorkspaceId && !/^\d+$/.test(c.kantataWorkspaceId)) {
      var m = c.kantataWorkspaceId.match(/workspaces\/(\d+)/) || c.kantataUrl.match(/workspaces\/(\d+)/);
      if (m) c.kantataWorkspaceId = m[1]; else errors.push("Kantata workspace id is the number in the project URL (…/workspaces/12345).");
    }
    if (!c.kantataWorkspaceId && c.kantataUrl) { var m2 = c.kantataUrl.match(/workspaces\/(\d+)/); if (m2) c.kantataWorkspaceId = m2[1]; }
    c.modules = (Array.isArray(c.modules) ? c.modules : []).map(str).filter(Boolean);
    c.answers = Array.isArray(c.answers) ? c.answers.filter(function (a) { return a && str(a.question); }) : [];
    c.milestones = Array.isArray(c.milestones) ? c.milestones : [];
    return { ok: !errors.length, customer: c, errors: errors };
  }

  // Creates or updates a customer. A new customer is keyed by its Harness account id (or a name slug).
  // Resolves { ok, key, customer, errors }.
  function saveCustomer(input, existingKey) {
    var v = validateCustomer(input);
    if (!v.ok) return Promise.resolve({ ok: false, errors: v.errors });
    return update(function (s) {
      var c = v.customer;
      var key = existingKey || c.harnessAccountId || slug(c.name);
      if (!existingKey && s.customers[key]) {
        // Same account twice: update in place rather than failing (it is what the user means).
        c = Object.assign({}, s.customers[key], c);
      } else if (existingKey && s.customers[existingKey]) {
        // An edit only changes the fields it sends.
        var sent = {};
        Object.keys(input).forEach(function (f) { if (f in c) sent[f] = c[f]; });
        if ("kantataUrl" in input && c.kantataWorkspaceId) sent.kantataWorkspaceId = c.kantataWorkspaceId;
        c = Object.assign({}, s.customers[existingKey], sent);
      }
      c.key = key;
      c.createdAt = c.createdAt || new Date().toISOString();
      c.updatedAt = new Date().toISOString();
      s.customers[key] = c;
      s.active = key;
      return { ok: true, key: key, customer: c, errors: [] };
    });
  }

  // Adds a validated plan pack. Creates the customer when it is new. Resolves { ok, key, errors, plan }.
  function savePlanText(text, intoKey) {
    var v = C.validatePlan(text);
    if (!v.ok) return Promise.resolve({ ok: false, errors: v.errors });
    var e = v.plan.engagement;
    return update(function (s) {
      var key = intoKey || e.harnessAccountId || (Object.keys(s.customers).filter(function (k) { return s.customers[k].name === e.customer; })[0]) || slug(e.customer);
      s.plans[key] = C.mergePlan(s.plans[key] || null, v.plan);
      var cur = s.customers[key] || { key: key, name: e.customer, harnessAccountId: e.harnessAccountId, modules: [], answers: [], milestones: [], createdAt: new Date().toISOString() };
      ["aeName", "aeSlackId", "psEngineer"].forEach(function (f) { if (!cur[f] && e[f]) cur[f] = e[f]; });
      if (!cur.harnessAccountId && e.harnessAccountId) cur.harnessAccountId = e.harnessAccountId;
      if (!cur.startDate && e.startDate) cur.startDate = e.startDate;
      if (!cur.endDate && e.endDate) cur.endDate = e.endDate;
      if (!(cur.modules || []).length) cur.modules = v.plan.package.modules.map(function (m) { return m.code; });
      if (v.plan.answers && v.plan.answers.length && !(cur.answers || []).length) cur.answers = v.plan.answers;
      s.customers[key] = cur;
      s.active = key;
      return { ok: true, key: key, errors: v.errors, plan: s.plans[key], customer: cur };
    });
  }

  // Kantata milestones (from the API or a pasted export) are kept on the customer.
  function setMilestones(key, milestones) {
    return update(function (s) {
      var c = s.customers[key];
      if (!c) return { ok: false, errors: ["Unknown customer."] };
      c.milestones = milestones;
      c.milestonesAt = new Date().toISOString();
      return { ok: true, count: milestones.length };
    });
  }
  function attachKantata(key, input) {
    var k = C.parseKantata(input);
    if (!k.ok) return Promise.resolve({ ok: false, errors: k.errors });
    return setMilestones(key, k.milestones).then(function (r) { return r.ok ? { ok: true, key: key, count: k.milestones.length, errors: [] } : r; });
  }

  function removeCustomer(key) {
    return update(function (s) {
      ["customers", "plans", "calls", "current", "history", "discover"].forEach(function (c) { delete s[c][key]; });
      if (s.active === key) s.active = Object.keys(s.customers)[0] || "";
    });
  }
  function setActive(key) { return update(function (s) { s.active = key; }); }
  function setGlobal(cfg) { return update(function (s) { s.config.global = Object.assign({}, s.config.global || {}, cfg); }); }

  // ------------------------------------------------------------------ calls
  function callsOf(s, key) { return (s.calls && s.calls[key]) || []; }
  function currentCall(s, key) {
    var id = s.current && s.current[key];
    return callsOf(s, key).filter(function (c) { return c.id === id; })[0] || null;
  }
  // Writes one call record back (insert when new) and makes it current unless it is finished.
  function putCall(s, key, call) {
    var list = callsOf(s, key).filter(function (c) { return c.id !== call.id; });
    list.unshift(call);
    list.sort(function (a, b) { return (b.n || 0) - (a.n || 0); });
    s.calls[key] = list.slice(0, MAX_CALLS);
    if (call.status !== "finished") s.current[key] = call.id;
    else if (s.current[key] === call.id) delete s.current[key];
  }
  function saveCall(key, call) { return update(function (s) { putCall(s, key, call); }); }
  function deleteCall(key, id) {
    return update(function (s) {
      s.calls[key] = callsOf(s, key).filter(function (c) { return c.id !== id; });
      if (s.current[key] === id) delete s.current[key];
    });
  }
  function nextCallNumber(s, key) { return callsOf(s, key).reduce(function (n, c) { return Math.max(n, c.n || 0); }, 0) + 1; }

  // Wrap-ups the next agenda builds on: finished calls first (newest first), then v1 history.
  function historyOf(s, key) {
    var fin = callsOf(s, key).filter(function (c) { return c.status === "finished" && c.final; }).map(function (c) { return c.final; });
    return fin.concat((s.history && s.history[key]) || []).sort(function (a, b) { return String(b.finishedAt || b.date).localeCompare(String(a.finishedAt || a.date)); });
  }

  // --------------------------------------------------------------- discover
  function saveDiscover(key, snap) {
    return update(function (s) {
      var list = (s.discover[key] || []).slice();
      list.unshift(snap);
      s.discover[key] = list.slice(0, MAX_DISCOVER);
    });
  }

  // Which customer to show: the Harness account in the active tab if we know it, else the last used.
  function pickKey(state, acct) {
    var cs = state.customers || {};
    if (acct) {
      if (cs[acct]) return acct;
      var hit = Object.keys(cs).filter(function (k) { return cs[k].harnessAccountId === acct; })[0];
      if (hit) return hit;
    }
    if (state.active && cs[state.active]) return state.active;
    return Object.keys(cs)[0] || "";
  }

  root.HACompanion = root.HACompanion || {};
  root.HACompanion.store = {
    ANY: ANY, KEY: KEY, empty: empty, migrate: migrate, load: load, save: save, update: update, slug: slug,
    validateCustomer: validateCustomer, saveCustomer: saveCustomer, savePlanText: savePlanText,
    setMilestones: setMilestones, attachKantata: attachKantata, removeCustomer: removeCustomer,
    setActive: setActive, setGlobal: setGlobal,
    newCallRecord: newCallRecord, callsOf: callsOf, currentCall: currentCall, putCall: putCall, saveCall: saveCall,
    deleteCall: deleteCall, nextCallNumber: nextCallNumber, historyOf: historyOf,
    saveDiscover: saveDiscover, pickKey: pickKey
  };
  if (typeof module !== "undefined" && module.exports) module.exports = root.HACompanion.store;
})(typeof window !== "undefined" ? window : globalThis);
