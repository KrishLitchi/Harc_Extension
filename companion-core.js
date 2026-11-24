// Harness Call Companion — pure logic (no DOM, no network, no chrome.*).
//
// Everything the side panel decides lives here so it can be unit-tested in Node:
// plan-pack validation, Kantata board parsing, the call agenda, note extraction from a transcript,
// calendar (ICS) parsing, the time entry, "what is missing from your updates", the minutes of
// meeting, and the Slack post.
(function (root) {
  "use strict";

  var PLAN_SCHEMA = "harc.plan/1";
  var AI_SCHEMA = "harc.callsummary/1";
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var STATUSES = ["not_started", "in_progress", "completed"];
  var NOTE_KINDS = ["decision", "action", "red", "green", "question", "escalate", "note"];
  var KIND_LABEL = {
    decision: "Decision", action: "Action", red: "Red flag", green: "Green flag",
    question: "Question", escalate: "Escalation", note: "Note"
  };

  var s = function (v) { return typeof v === "string" ? v.trim() : ""; };
  var isObj = function (v) { return v && typeof v === "object" && !Array.isArray(v); };
  var num = function (v) { return typeof v === "number" && isFinite(v) ? v : null; };
  var pad = function (n) { return (n < 10 ? "0" : "") + n; };
  var ymd = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  var uid = function (p) { return p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3); };

  // ---------------------------------------------------------------- modules
  var MODULES = [
    { code: "CI", name: "Continuous Integration", re: /\b(ci|continuous integration|build cache|test intelligence)\b/i },
    { code: "CD", name: "Continuous Delivery", re: /\b(cd|continuous delivery|deployment|deploy|canary|rollback)\b/i },
    { code: "GitOps", name: "GitOps", re: /\b(gitops|argo\s?cd|argo)\b/i },
    { code: "IaCM", name: "Infrastructure as Code Mgmt", re: /\b(iacm|terraform|opentofu|infrastructure as code|workspace)\b/i },
    { code: "STO", name: "Security Testing Orchestration", re: /\b(sto|security testing|sast|dast|snyk|scan)\b/i },
    { code: "SCS", name: "Supply Chain Security", re: /\b(scs|supply chain|sbom|slsa)\b/i },
    { code: "CCM", name: "Cloud Cost Management", re: /\b(ccm|cloud cost|finops|budget)\b/i },
    { code: "FF", name: "Feature Flags", re: /\b(ff|feature flag|feature flags)\b/i },
    { code: "CE", name: "Chaos Engineering", re: /\b(chaos|resilience)\b/i },
    { code: "SRM", name: "Service Reliability", re: /\b(srm|slo|sli|service reliability)\b/i },
    { code: "IDP", name: "Developer Portal", re: /\b(idp|developer portal|backstage|catalog)\b/i },
    { code: "PL", name: "Platform", re: /\b(rbac|sso|saml|governance|opa|policy|policies|delegate|connector|secret|org structure|organization|platform)\b/i }
  ];
  function detectModule(text) {
    var t = String(text || "");
    for (var i = 0; i < MODULES.length; i++) if (MODULES[i].re.test(t)) return MODULES[i].code;
    return "";
  }

  // ------------------------------------------------------------- plan pack
  function parseJson(input) {
    if (isObj(input)) return { ok: true, value: input };
    try { return { ok: true, value: JSON.parse(String(input)) }; }
    catch (e) { return { ok: false, error: "Not valid JSON: " + e.message }; }
  }

  function cleanMilestone(m, i, errors, defaultSource) {
    if (!isObj(m)) { errors.push("milestones[" + i + "]: not an object (skipped)"); return null; }
    var title = s(m.title);
    if (!title) { errors.push("milestones[" + i + "]: missing title (skipped)"); return null; }
    var status = STATUSES.indexOf(m.status) >= 0 ? m.status : "not_started";
    var due = s(m.dueDate);
    if (due && !DATE_RE.test(due)) { errors.push("milestones[" + i + "]: dueDate must be YYYY-MM-DD (dropped)"); due = ""; }
    var out = {
      id: s(m.id) || ("m" + (i + 1)), title: title, module: s(m.module), dueDate: due, status: status,
      source: m.source === "kantata" ? "kantata" : (defaultSource || "harc")
    };
    var pc = num(m.percentComplete); if (pc !== null) out.percentComplete = Math.max(0, Math.min(100, Math.round(pc)));
    var hb = num(m.hoursBudget); if (hb !== null && hb >= 0) out.hoursBudget = hb;
    var hl = num(m.hoursLogged); if (hl !== null && hl >= 0) out.hoursLogged = hl;
    if (Array.isArray(m.openTasks)) out.openTasks = m.openTasks.map(s).filter(Boolean).slice(0, 12);
    return out;
  }

  // Returns { ok, plan, errors }. Bad rows are skipped and reported; structural problems fail it.
  function validatePlan(input) {
    var p = parseJson(input);
    if (!p.ok) return { ok: false, errors: [p.error] };
    var raw = p.value, errors = [];
    if (!isObj(raw) || raw.schema !== PLAN_SCHEMA) return { ok: false, errors: ['This is not a plan pack (schema must be "' + PLAN_SCHEMA + '").'] };
    var eng = isObj(raw.engagement) ? raw.engagement : {};
    if (!s(eng.customer)) return { ok: false, errors: ["engagement.customer is required."] };
    var plan = {
      schema: PLAN_SCHEMA, exportedAt: s(raw.exportedAt),
      engagement: {
        customer: s(eng.customer), harnessAccountId: s(eng.harnessAccountId), harcEngagementId: s(eng.harcEngagementId),
        aeName: s(eng.aeName), aeSlackId: s(eng.aeSlackId), psEngineer: s(eng.psEngineer), slackChannel: s(eng.slackChannel),
        startDate: DATE_RE.test(s(eng.startDate)) ? s(eng.startDate) : "", endDate: DATE_RE.test(s(eng.endDate)) ? s(eng.endDate) : ""
      },
      package: { modules: [], notes: "" }, modules: [], milestones: [], answers: []
    };
    if (raw.answers != null) plan.answers = parseAnswers(raw.answers);
    if (isObj(raw.package)) {
      plan.package.notes = s(raw.package.notes);
      (Array.isArray(raw.package.modules) ? raw.package.modules : []).forEach(function (m, i) {
        var code = s(isObj(m) ? m.code : m);
        if (!code) { errors.push("package.modules[" + i + "]: missing code (skipped)"); return; }
        plan.package.modules.push({ code: code, name: s(m.name), tier: s(m.tier) });
      });
    }
    (Array.isArray(raw.modules) ? raw.modules : []).forEach(function (m, i) {
      if (!isObj(m) || !s(m.module)) { errors.push("modules[" + i + "]: missing module (skipped)"); return; }
      var total = Math.max(0, Math.floor(num(m.total) || 0));
      var answered = Math.max(0, Math.floor(num(m.answered) || 0));
      if (answered > total) { errors.push("modules[" + i + "]: answered > total (clamped)"); answered = total; }
      var qs = [];
      (Array.isArray(m.openQuestions) ? m.openQuestions : []).forEach(function (q, j) {
        if (!isObj(q) || !s(q.text)) { errors.push("modules[" + i + "].openQuestions[" + j + "]: missing text (skipped)"); return; }
        qs.push({ id: s(q.id) || (s(m.module).toLowerCase() + "-q" + (j + 1)), text: s(q.text), owner: q.owner === "ps" ? "ps" : "customer", blocking: q.blocking === true });
      });
      plan.modules.push({ module: s(m.module), answered: answered, total: total, openQuestions: qs });
    });
    (Array.isArray(raw.milestones) ? raw.milestones : []).forEach(function (m, i) {
      var c = cleanMilestone(m, i, errors, "harc"); if (c) plan.milestones.push(c);
    });
    if (!plan.modules.length && !plan.milestones.length && !plan.package.modules.length && !plan.answers.length) {
      return { ok: false, errors: ["A plan pack needs at least one of modules, milestones, package or answers."] };
    }
    return { ok: true, plan: plan, errors: errors };
  }

  // Merge an incoming plan into the stored one: sections the new pack carries replace the old ones;
  // milestones are replaced per source so a Kantata refresh does not wipe HArc milestones.
  function mergePlan(old, inc) {
    if (!old) return inc;
    var out = JSON.parse(JSON.stringify(old));
    var e = inc.engagement;
    Object.keys(e).forEach(function (k) { if (e[k]) out.engagement[k] = e[k]; });
    if (inc.exportedAt) out.exportedAt = inc.exportedAt;
    if (inc.package.modules.length) out.package = inc.package;
    if (inc.modules.length) out.modules = inc.modules;
    if (inc.answers && inc.answers.length) out.answers = inc.answers;
    if (inc.milestones.length) {
      var sources = {};
      inc.milestones.forEach(function (m) { sources[m.source] = true; });
      out.milestones = out.milestones.filter(function (m) { return !sources[m.source]; }).concat(inc.milestones);
    }
    return out;
  }

  // ------------------------------------------------------- intake answers
  // The answers given in HArc intake, as [{ module, question, answer }]. Accepts JSON (an array, { answers },
  // or HArc's modules[].questions[]) or text, one per line:
  //   CI | Which SCM do you use? | GitHub Enterprise
  //   Which SCM do you use? GitHub Enterprise          (split after the "?")
  //   SCM: GitHub Enterprise                            (split at the first ":")
  // A line "## CD" or "[CD]" sets the module for the lines below it.
  function parseAnswers(input) {
    var out = [];
    var push = function (mod, q, a) {
      q = s(q); a = typeof a === "string" ? a.trim() : (a == null ? "" : String(a));
      if (!q) return;
      out.push({ module: s(mod) || detectModule(q + " " + a), question: q, answer: a });
    };
    var v = input;
    if (typeof v === "string") {
      var t = v.trim();
      if (/^[\[{]/.test(t)) { var p = parseJson(t); if (p.ok) v = p.value; }
    }
    if (Array.isArray(v) || isObj(v)) {
      var rows = Array.isArray(v) ? v : (Array.isArray(v.answers) ? v.answers : null);
      if (rows) rows.forEach(function (r) { if (isObj(r)) push(r.module, r.question || r.q || r.text, r.answer != null ? r.answer : r.a); });
      else if (Array.isArray(v.modules)) v.modules.forEach(function (m) {
        (Array.isArray(m.questions) ? m.questions : []).forEach(function (q) { if (isObj(q)) push(m.module || m.code, q.text || q.question, q.answer); });
      });
      return out.slice(0, 600);
    }
    var mod = "";
    String(v || "").split(/\r?\n/).forEach(function (raw) {
      var ln = raw.replace(/^\s*[-*•]\s*/, "").trim();
      if (!ln) return;
      var h = ln.match(/^(?:#+\s*|\[)([A-Za-z]{2,6})\]?\s*$/);
      if (h) { mod = canonModule(h[1]); return; }
      var parts = ln.split("|").map(function (x) { return x.trim(); });
      if (parts.length >= 3) return push(canonModule(parts[0]) || mod, parts[1], parts.slice(2).join(" | "));
      if (parts.length === 2) return push(mod, parts[0], parts[1]);
      var qi = ln.indexOf("?");
      if (qi > 0 && qi < ln.length - 1) return push(mod, ln.slice(0, qi + 1), ln.slice(qi + 1).replace(/^[\s:=-]+/, ""));
      var ci = ln.indexOf(":");
      if (ci > 0) return push(mod, ln.slice(0, ci), ln.slice(ci + 1));
      push(mod, ln, "");
    });
    return out.slice(0, 600);
  }
  function canonModule(code) {
    var c = s(code).toLowerCase();
    for (var i = 0; i < MODULES.length; i++) if (MODULES[i].code.toLowerCase() === c) return MODULES[i].code;
    return "";
  }

  // The plan the agenda and wrap-up work from: what was typed into the customer form, plus an imported
  // HArc plan pack if there is one. Form fields win; Kantata milestones on the customer replace the pack's
  // Kantata milestones; intake answers with no answer become open customer questions.
  function planFromCustomer(cust, pack) {
    cust = cust || {};
    var p = pack ? JSON.parse(JSON.stringify(pack)) : { schema: PLAN_SCHEMA, engagement: {}, package: { modules: [], notes: "" }, modules: [], milestones: [], answers: [] };
    var e = p.engagement = p.engagement || {};
    e.customer = cust.name || e.customer || "";
    ["harnessAccountId", "aeName", "aeSlackId", "psEngineer", "startDate", "endDate"].forEach(function (f) { if (cust[f]) e[f] = cust[f]; });
    if (cust.slackChannelUrl) e.slackChannel = e.slackChannel || cust.slackChannelUrl;
    if ((cust.modules || []).length) {
      p.package = p.package || { notes: "" };
      p.package.modules = cust.modules.map(function (code) { var m = MODULES.filter(function (x) { return x.code === code; })[0]; return { code: code, name: m ? m.name : code, tier: "" }; });
    }
    var answers = (cust.answers && cust.answers.length) ? cust.answers : (p.answers || []);
    p.answers = answers;
    if (answers.length) {
      var have = {};
      (p.modules || []).forEach(function (m) { have[m.module.toLowerCase()] = m; });
      var byMod = {};
      answers.forEach(function (a) { var k = a.module || "PL"; (byMod[k] = byMod[k] || []).push(a); });
      Object.keys(byMod).forEach(function (k) {
        if (have[k.toLowerCase()]) return;
        var rows = byMod[k], open = rows.filter(function (a) { return !s(a.answer) || /^(tbd|unknown|\?|n\/a|pending)$/i.test(s(a.answer)); });
        p.modules.push({ module: k, answered: rows.length - open.length, total: rows.length,
          openQuestions: open.slice(0, 8).map(function (a, i) { return { id: k.toLowerCase() + "-a" + (i + 1), text: a.question, owner: "customer", blocking: false }; }) });
      });
    }
    if ((cust.milestones || []).length) {
      var srcs = {};
      cust.milestones.forEach(function (m) { srcs[m.source || "kantata"] = true; });
      p.milestones = (p.milestones || []).filter(function (m) { return !srcs[m.source]; }).concat(cust.milestones);
    }
    return p;
  }

  // ------------------------------------------------------------- call timer
  // A call is one or more segments (Pause ends one, Resume opens the next). Minutes = the sum.
  function segmentMinutes(segments, now) {
    var ms = (segments || []).reduce(function (n, sg) {
      var a = Date.parse(sg.start), b = sg.end ? Date.parse(sg.end) : (now || Date.now());
      return n + (isFinite(a) && isFinite(b) && b > a ? b - a : 0);
    }, 0);
    return ms / 60000;
  }

  // ---------------------------------------------------------------- Kantata
  // Accepts the raw tasks payload of a Kantata workspace: an array of stories, { items: [...] }, or the
  // MCP tool wrapper { result: "<json string>" }. Top-level milestones become plan milestones.
  function parseKantata(input) {
    var v = input;
    if (typeof v === "string") { var p = parseJson(v); if (!p.ok) return { ok: false, errors: [p.error] }; v = p.value; }
    if (isObj(v) && typeof v.result === "string") { var p2 = parseJson(v.result); if (!p2.ok) return { ok: false, errors: [p2.error] }; v = p2.value; }
    if (isObj(v) && isObj(v.stories) && !Array.isArray(v.items)) {
      // Raw Kantata API response: { results: [{ key: "stories", id }], stories: { id: {...} } }
      var order = Array.isArray(v.results) ? v.results.filter(function (r) { return r.key === "stories"; }).map(function (r) { return String(r.id); }) : Object.keys(v.stories);
      v = order.map(function (id) { return v.stories[id]; }).filter(Boolean);
    }
    var items = Array.isArray(v) ? v : (isObj(v) && Array.isArray(v.items) ? v.items : null);
    if (!items) return { ok: false, errors: ["Expected a Kantata task list (an array or { items: [...] })."] };
    var byParent = {};
    items.forEach(function (t) { if (t && t.parent_id != null) (byParent[t.parent_id] = byParent[t.parent_id] || []).push(t); });
    var st = { completed: "completed", started: "in_progress", "not started": "not_started" };
    var tops = items.filter(function (t) { return t && t.story_type === "milestone" && t.parent_id == null; })
      .sort(function (a, b) { return (a.position || 0) - (b.position || 0); });
    if (!tops.length) return { ok: false, errors: ["No top-level milestones found in that Kantata payload."] };
    var milestones = tops.map(function (t, i) {
      var kids = [];
      (function walk(id) { (byParent[id] || []).forEach(function (k) { kids.push(k); walk(k.id); }); })(t.id);
      var open = kids.filter(function (k) { return k.story_type === "task" && k.state !== "completed"; })
        .sort(function (a, b) { return String(a.due_date || "9").localeCompare(String(b.due_date || "9")); })
        .map(function (k) { return s(k.title) + (k.due_date ? " (due " + k.due_date + ")" : ""); });
      var est = num(t.sub_stories_time_estimate_in_minutes) || num(t.time_estimate_in_minutes);
      var logged = (num(t.sub_stories_billable_time_in_minutes) || 0) + (num(t.logged_billable_time_in_minutes) || 0);
      var m = {
        id: "k" + t.id, title: s(t.title), module: detectModule(t.title), dueDate: DATE_RE.test(t.due_date || "") ? t.due_date : "",
        status: st[t.state] || "not_started", source: "kantata", openTasks: open.slice(0, 12)
      };
      if (num(t.percentage_complete) !== null) m.percentComplete = t.percentage_complete;
      if (est) m.hoursBudget = Math.round(est / 6) / 10;
      if (logged) m.hoursLogged = Math.round(logged / 6) / 10;
      return m;
    });
    return { ok: true, milestones: milestones, errors: [] };
  }

  // ----------------------------------------------------------------- agenda
  var KIND_ORDER = { carryover: 0, blocked: 1, behind: 2, soon: 3, discovery: 4, drift: 5 };
  var EST_MIN = { carryover: 10, blocked: 10, behind: 10, soon: 5, discovery: 10, drift: 5 };

  function daysBetween(a, b) { return Math.round((b - a) / 86400000); }
  function parseDay(str) { return DATE_RE.test(str || "") ? new Date(str + "T12:00:00") : null; }

  // ctx: { plan, history: [wrap-up, newest first], commitments: pack|null, now: Date }
  function buildAgenda(ctx) {
    var plan = ctx.plan, now = ctx.now || new Date(), items = [];
    var last = (ctx.history || [])[0] || null;
    var add = function (kind, pri, title, detail, module, meta) {
      items.push({ id: kind + ":" + (items.length + 1) + ":" + title.slice(0, 24), kind: kind, priority: pri, title: title, detail: detail || "", module: module || "", estMin: EST_MIN[kind], meta: meta || null });
    };

    if (last) {
      (last.openActions || []).slice(0, 6).forEach(function (a) {
        add("carryover", 1, "Follow up: " + a.text, "From the " + last.date + " call" + (a.owner ? " · owner " + a.owner : ""), a.module);
      });
      (last.uncovered || []).slice(0, 4).forEach(function (u) {
        add("carryover", 2, "Not covered last time: " + u.title, "Carried over from " + last.date + (u.reason ? " · why: " + u.reason : ""), u.module);
      });
      (last.nextAgenda || []).slice(0, 4).forEach(function (t) {
        if (!(last.uncovered || []).some(function (u) { return u.title === t; })) add("carryover", 2, t, "Planned on " + last.date, "");
      });
    }
    if (!plan) return finalize(items);

    // customer owes: blocking questions first, then the rest of the module's open customer questions
    (plan.modules || []).forEach(function (m) {
      var owed = m.openQuestions.filter(function (q) { return q.owner === "customer"; });
      var block = owed.filter(function (q) { return q.blocking; });
      if (block.length) add("blocked", 1, m.module + ": " + block.length + " blocking question" + (block.length > 1 ? "s" : "") + " still unanswered", block.slice(0, 3).map(function (q) { return q.text; }).join(" · "), m.module, { questions: block });
    });

    // behind plan (milestones)
    (plan.milestones || []).forEach(function (m) {
      if (m.status === "completed") return;
      var due = parseDay(m.dueDate), late = due ? daysBetween(due, now) : 0;
      var burn = m.hoursBudget ? (m.hoursLogged || 0) / m.hoursBudget : null;
      var pct = m.percentComplete == null ? null : m.percentComplete / 100;
      if (due && late > 0) {
        add("behind", 1, m.title + " is " + late + " day" + (late > 1 ? "s" : "") + " past its due date", "Due " + m.dueDate + (m.percentComplete != null ? " · " + m.percentComplete + "% complete" : "") + (m.openTasks && m.openTasks.length ? " · open: " + m.openTasks.slice(0, 2).join("; ") : ""), m.module, { milestone: m.id });
      } else if (burn !== null && pct !== null && burn - pct > 0.25) {
        add("behind", 2, m.title + ": " + Math.round(burn * 100) + "% of hours used for " + Math.round(pct * 100) + "% complete", "Budget " + m.hoursBudget + "h · logged " + (m.hoursLogged || 0) + "h. Check scope or blockers." + (m.source === "kantata" ? " (Kantata hours can double-count nested tasks: verify.)" : ""), m.module, { milestone: m.id });
      } else if (due && late <= 0 && late >= -14 && m.status !== "completed") {
        add("soon", 2, m.title + " is due " + (late === 0 ? "today" : "in " + (-late) + " day" + (late < -1 ? "s" : "")), (m.openTasks && m.openTasks.length ? "Open: " + m.openTasks.slice(0, 3).join("; ") : "Due " + m.dueDate), m.module, { milestone: m.id });
      }
    });

    // engagement window: how much of it is used
    var eng = plan.engagement || {}, sd = parseDay(eng.startDate), ed = parseDay(eng.endDate);
    if (sd && ed && ed > sd) {
      var left = daysBetween(now, ed), used = Math.max(0, Math.min(1, (now - sd) / (ed - sd)));
      var msAll = plan.milestones || [], done = msAll.filter(function (m) { return m.status === "completed"; }).length;
      var donePct = msAll.length ? done / msAll.length : null;
      if (left < 0) add("behind", 1, "Engagement end date passed " + (-left) + " day" + (left < -1 ? "s" : "") + " ago (" + eng.endDate + ")", (msAll.length ? done + "/" + msAll.length + " milestones complete. " : "") + "Agree an extension or a close-out plan with the AE.", "", { window: true });
      else if (donePct !== null && used - donePct > 0.25) add("behind", 2, "Engagement " + Math.round(used * 100) + "% through, " + Math.round(donePct * 100) + "% of milestones complete", left + " days left (ends " + eng.endDate + "). Re-plan the remaining milestones.", "", { window: true });
      else if (left <= 21) add("soon", 2, "Engagement ends in " + left + " day" + (left === 1 ? "" : "s") + " (" + eng.endDate + ")", "Line up the close-out and handover.", "", { window: true });
    }

    // discovery gaps: least complete modules first (top 3)
    (plan.modules || []).filter(function (m) { return m.total > 0 && m.answered < m.total; })
      .sort(function (a, b) { return a.answered / a.total - b.answered / b.total; }).slice(0, 3)
      .forEach(function (m) {
        var qs = m.openQuestions.filter(function (q) { return q.owner === "ps"; });
        var cust = m.openQuestions.filter(function (q) { return q.owner === "customer"; });
        add("discovery", 3, m.module + " discovery is " + Math.round(m.answered / m.total * 100) + "% answered (" + (m.total - m.answered) + " left)",
          (cust[0] ? "Ask: " + cust[0].text : (qs[0] ? "Prep: " + qs[0].text : "")), m.module, { questions: m.openQuestions.slice(0, 5) });
      });

    // drift from the purchased package
    var pkg = (plan.package && plan.package.modules) || [];
    if (pkg.length) {
      var codes = pkg.map(function (m) { return m.code.toLowerCase(); });
      var worked = {};
      (plan.modules || []).forEach(function (m) { worked[m.module.toLowerCase()] = true; });
      (plan.milestones || []).forEach(function (m) { if (m.module) worked[m.module.toLowerCase()] = true; });
      var untouched = pkg.filter(function (m) { return !worked[m.code.toLowerCase()]; });
      if (untouched.length) add("drift", 2, "Purchased but not planned: " + untouched.map(function (m) { return m.code; }).join(", "), "In the package, no discovery or milestone yet. Confirm priority and timing.", untouched[0].code);
      var outside = Object.keys(worked).filter(function (k) { return codes.indexOf(k) < 0 && k !== "pl"; }); // PL (platform) underpins every package
      if (outside.length) add("drift", 2, "Work outside the package: " + outside.join(", ").toUpperCase(), "Plan covers modules the customer did not buy. Scope check before more hours go in.", outside[0]);
    }
    var cm = ctx.commitments && ctx.commitments.commitments;
    if (cm && cm.length) add("drift", 3, "Re-check " + cm.length + " account commitments", "Run the Commitments check on the Harness tab and walk the drifted rows.", "PL");

    return finalize(items);

    function finalize(list) {
      // A leftover that the plan re-derives today (same title) is shown once, as the fresh item.
      var fresh = {};
      list.forEach(function (it) { if (it.kind !== "carryover") fresh[it.title] = true; });
      list = list.filter(function (it) { return it.kind !== "carryover" || !fresh[it.title.replace(/^(Not covered last time: |Follow up: )/, "")]; });
      list.sort(function (a, b) { return a.priority - b.priority || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]; });
      return list.slice(0, 14).map(function (it) { it.id = it.kind + "-" + hash(it.title); return it; });
    }
  }

  function hash(str) {
    var h = 5381; for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  function agendaMinutes(items) { return items.reduce(function (n, it) { return n + (it.estMin || 5); }, 0); }

  // ------------------------------------------------------- transcript -> notes
  var RULES = [
    { kind: "escalate", re: /\bescalat/i },
    { kind: "red", re: /\b(block(ed|er|ing)?|risk|concern(ed)?|worried|delay(ed)?|slip(ped|ping)?|behind|can['’]t|cannot|unable|not able|no access|waiting on|stuck|failing|failed|outage|deadline)\b/i },
    { kind: "decision", re: /\b(we (decided|agreed)|decided|agreed|going with|let['’]s go with|approved|signed off|confirmed that)\b/i },
    { kind: "action", re: /\b(action item|follow[- ]?up|(?:i|we)['’]ll|i will|we will|will (send|share|set up|schedule|check|review|get|provide|create)|to[- ]?do|next step|by (monday|tuesday|wednesday|thursday|friday|eod|end of (day|week)))\b/i },
    { kind: "green", re: /\b(went well|working (well|great)|success(ful(ly)?)?|completed|all set|go[- ]?live|rolled out|happy with|great progress|ahead of schedule|resolved|passed)\b/i },
    { kind: "question", re: /\?\s*$/ }
  ];

  // Heuristic suggestions only: the user accepts or discards each one. Handles plain text, "Name: text",
  // "[00:12:03] Name: text", and WebVTT / SRT cue files.
  function extractFromTranscript(text) {
    var lines = String(text || "").replace(/\r/g, "").split("\n");
    var out = [], seen = {};
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line || /^WEBVTT/i.test(line) || /^\d+$/.test(line) || /-->/.test(line)) return;
      line = line.replace(/^\[?\(?\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\)?\]?\s*[-–]?\s*/, "");
      var speaker = "";
      var sm = line.match(/^([A-Z][\w.'-]*(?:\s[A-Z][\w.'-]*){0,2}):\s+(.*)$/);
      if (sm) { speaker = sm[1]; line = sm[2]; }
      if (line.length < 15 || line.length > 400) return;
      for (var i = 0; i < RULES.length; i++) {
        if (RULES[i].re.test(line)) {
          var key = RULES[i].kind + line.toLowerCase();
          if (seen[key]) return; seen[key] = true;
          out.push({ id: uid("s"), kind: RULES[i].kind, text: line, module: detectModule(line), owner: speaker });
          return;
        }
      }
    });
    return out.slice(0, 60);
  }

  // ------------------------------------------------------------------- ICS
  function unfold(text) { return String(text || "").replace(/\r?\n[ \t]/g, "").split(/\r?\n/); }
  function unescapeIcs(v) { return String(v || "").replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\;/g, ";").replace(/\\\\/g, "\\"); }
  function icsDate(val, params) {
    var m = String(val).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
    if (!m) return null;
    if (!m[4]) return new Date(+m[1], +m[2] - 1, +m[3]);
    if (m[7]) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]); // floating / TZID: treated as local time
  }
  function parseDuration(v) {
    var m = String(v).match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
    if (!m) return 0;
    return ((+m[1] || 0) * 7 * 1440) + ((+m[2] || 0) * 1440) + ((+m[3] || 0) * 60) + (+m[4] || 0);
  }

  function parseICS(text) {
    var events = [], cur = null;
    unfold(text).forEach(function (line) {
      if (line === "BEGIN:VEVENT") { cur = { attendees: [] }; return; }
      if (line === "END:VEVENT") {
        if (cur && cur.start) {
          if (!cur.end) cur.end = new Date(cur.start.getTime() + (cur.durMin || 0) * 60000);
          cur.durationMin = Math.max(0, Math.round((cur.end - cur.start) / 60000));
          events.push({ summary: cur.summary || "(no title)", start: cur.start.toISOString(), end: cur.end.toISOString(), durationMin: cur.durationMin, attendees: cur.attendees, description: cur.description || "" });
        }
        cur = null; return;
      }
      if (!cur) return;
      var i = line.indexOf(":"); if (i < 0) return;
      var head = line.slice(0, i).split(";"), name = head[0].toUpperCase(), val = line.slice(i + 1);
      if (name === "SUMMARY") cur.summary = unescapeIcs(val);
      else if (name === "DESCRIPTION") cur.description = unescapeIcs(val);
      else if (name === "DTSTART") cur.start = icsDate(val);
      else if (name === "DTEND") cur.end = icsDate(val);
      else if (name === "DURATION") cur.durMin = parseDuration(val);
      else if (name === "ATTENDEE") {
        var cn = head.filter(function (h) { return /^CN=/i.test(h); })[0];
        cur.attendees.push(cn ? cn.slice(3).replace(/^"|"$/g, "") : val.replace(/^mailto:/i, ""));
      }
    });
    return events;
  }

  // The call to log: the event in progress or most recently ended; failing that, the next one starting.
  function pickEvent(events, now) {
    var t = (now || new Date()).getTime();
    var started = events.filter(function (e) { return Date.parse(e.start) <= t; })
      .sort(function (a, b) { return Date.parse(b.start) - Date.parse(a.start); });
    if (started.length) return started[0];
    return events.slice().sort(function (a, b) { return Date.parse(a.start) - Date.parse(b.start); })[0] || null;
  }

  // "2:00 – 3:30pm", "14:00-15:00", "9am to 10:15am" (as shown in a Google Calendar event) -> minutes, or 0.
  function parseTimeRange(text) {
    var m = String(text || "").match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:–|—|-|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (!m) return 0;
    var toMin = function (h, mi, ap) {
      h = +h; mi = +(mi || 0); ap = (ap || "").toLowerCase();
      if (ap === "pm" && h < 12) h += 12;
      if (ap === "am" && h === 12) h = 0;
      return h * 60 + mi;
    };
    var endAp = m[6] || m[3], startAp = m[3] || m[6];
    var a = toMin(m[1], m[2], startAp), b = toMin(m[4], m[5], endAp);
    if (!m[3] && m[6] && a > b) a = toMin(m[1], m[2], m[6] === "pm" ? "am" : "pm"); // 11-12pm
    var d = b - a; if (d <= 0) d += 12 * 60;
    return d > 0 && d <= 12 * 60 ? d : 0;
  }

  // ------------------------------------------------------------- time entry
  // Hours rounded to the nearest quarter (up on ties), never below 0.25.
  function roundHours(minutes, step) {
    step = step || 0.25;
    var h = Math.max(0, minutes || 0) / 60;
    return Math.max(step, Math.round(Math.round(h / step * 1e6) / 1e6) * step);
  }

  function pick(notes, kind) { return notes.filter(function (n) { return n.kind === kind; }); }
  function clip(str, n) { str = String(str || "").replace(/\s+/g, " ").trim(); return str.length > n ? str.slice(0, n - 1).trimEnd() + "…" : str; }

  // Best guess for the milestone to bill: the unfinished one whose module the call touched most.
  function guessMilestone(call, plan) {
    var ms = ((plan && plan.milestones) || []).filter(function (m) { return m.status !== "completed"; });
    if (!ms.length) return "";
    var score = {};
    (call.notes || []).forEach(function (n) { if (n.module) score[n.module.toLowerCase()] = (score[n.module.toLowerCase()] || 0) + 1; });
    (call.agenda || []).forEach(function (a) { if (a.status === "covered" && a.module) score[a.module.toLowerCase()] = (score[a.module.toLowerCase()] || 0) + 2; });
    var best = null, bs = 0;
    ms.forEach(function (m) {
      var sc = (score[(m.module || "").toLowerCase()] || 0) + (m.status === "in_progress" ? 0.5 : 0);
      if (sc > bs) { bs = sc; best = m; }
    });
    return best && bs >= 1 ? best.id : "";
  }
  function buildTimeEntry(call, ctx) {
    var notes = call.notes || [], mins = call.minutes || 0;
    var ms = (ctx.plan && ctx.plan.milestones || []).filter(function (m) { return m.id === call.milestoneId; })[0] || null;
    var topics = [];
    pick(notes, "decision").slice(0, 2).forEach(function (n) { topics.push(clip(n.text, 80)); });
    pick(notes, "action").slice(0, 2).forEach(function (n) { topics.push(clip(n.text, 80)); });
    var covered = (call.agenda || []).filter(function (a) { return a.status === "covered"; }).map(function (a) { return clip(a.title, 60); });
    var parts = ["Call with " + (ctx.plan && ctx.plan.engagement.customer || call.customer || "customer")];
    if (call.tldr) parts.push(clip(call.tldr, 160));
    else if (covered.length) parts.push("Covered: " + covered.slice(0, 3).join("; "));
    if (topics.length) parts.push("Outcomes: " + topics.join("; "));
    var desc = clip(parts.map(function (x) { return x.replace(/[.\s]+$/, ""); }).join(". "), 500);
    return {
      date: call.date || ymd(new Date()), minutes: mins, hours: roundHours(mins),
      milestoneId: ms ? ms.id : "", milestone: ms ? ms.title : "", billable: true, description: desc,
      text: (ms ? ms.title + " | " : "") + roundHours(mins) + "h | " + (call.date || ymd(new Date())) + " | " + desc
    };
  }

  // ------------------------------------------------- what is missing + wrap-up
  function missingUpdates(call, ctx) {
    var notes = call.notes || [], gaps = [];
    var count = function (k) { return pick(notes, k).length; };
    var agenda = call.agenda || [];
    var open = agenda.filter(function (a) { return a.status !== "covered" && a.status !== "skipped"; });
    if (!notes.length && !call.tldr) gaps.push("Nothing was captured: add notes, paste a transcript, or import the AI summary.");
    var reasons = call.reasons || {};
    var why = agenda.filter(function (a) { return a.status !== "covered" && !s(reasons[a.id]); });
    if (open.length) gaps.push(open.length + " agenda item" + (open.length > 1 ? "s were" : " was") + " not marked covered or skipped: " + open.slice(0, 3).map(function (a) { return a.title; }).join("; ") + (open.length > 3 ? "…" : ""));
    if (why.length) gaps.push(why.length + " item" + (why.length > 1 ? "s" : "") + " not covered with no reason given. Say why so the AE and next call know.");
    if (!(call.followUp && DATE_RE.test(call.followUp.date || ""))) gaps.push("No follow-up date set.");
    if (!count("decision")) gaps.push("No decisions recorded. If none were made, say so in the summary.");
    if (!count("action")) gaps.push("No action items with an owner. The next call has nothing to follow up on.");
    var blocked = agenda.filter(function (a) { return a.kind === "blocked" && a.status === "covered"; });
    if (agenda.some(function (a) { return a.kind === "blocked"; }) && !blocked.length) gaps.push("Customer-owed blocking questions were not raised. Ask for an owner and a date.");
    if (!count("red") && !count("green") && !count("escalate")) gaps.push("No red or green flags. A one-line health read helps the AE.");
    if (ctx.plan && ctx.plan.engagement && !ctx.plan.engagement.aeName && !ctx.plan.engagement.aeSlackId) gaps.push("No AE configured, so the post cannot tag anyone.");
    if (!call.milestoneId) gaps.push("No Kantata milestone chosen for the time entry.");
    if (!call.minutes) gaps.push("No call duration. Import the calendar event or use the timer.");
    return gaps;
  }

  // What to carry into the next call, saved to history at wrap-up.
  function finalizeCall(call, ctx) {
    var agenda = call.agenda || [], notes = call.notes || [];
    return {
      date: call.date, customer: ctx.plan ? ctx.plan.engagement.customer : (call.customer || ""),
      tldr: call.tldr || "", minutes: call.minutes || 0,
      openActions: pick(notes, "action").map(function (n) { return { text: n.text, owner: n.owner || "", module: n.module || "" }; }),
      uncovered: agenda.filter(function (a) { return a.status !== "covered"; }).map(function (a) { return { title: a.title, module: a.module, reason: s((call.reasons || {})[a.id]) }; }),
      covered: agenda.filter(function (a) { return a.status === "covered"; }).map(function (a) { return { title: a.title, module: a.module }; }),
      nextAgenda: (call.nextAgenda || []).slice(),
      followUp: call.followUp && call.followUp.date ? { date: call.followUp.date, text: call.followUp.text || "" } : null,
      milestoneId: call.milestoneId || "", n: call.n || 0,
      flags: { red: pick(notes, "red").length, green: pick(notes, "green").length, escalations: pick(notes, "escalate").length },
      finishedAt: new Date().toISOString()
    };
  }

  // A heuristic TL;DR when the user has not written one.
  function autoTldr(call, ctx) {
    var notes = call.notes || [], bits = [];
    var covered = (call.agenda || []).filter(function (a) { return a.status === "covered"; });
    if (covered.length) bits.push("Covered " + covered.length + " agenda item" + (covered.length > 1 ? "s" : "") + " (" + covered.slice(0, 2).map(function (a) { return clip(a.title, 50); }).join("; ") + ")");
    var d = pick(notes, "decision").length, a = pick(notes, "action").length, r = pick(notes, "red").length, g = pick(notes, "green").length;
    var tail = [];
    if (d) tail.push(d + " decision" + (d > 1 ? "s" : ""));
    if (a) tail.push(a + " action" + (a > 1 ? "s" : ""));
    if (r) tail.push(r + " red flag" + (r > 1 ? "s" : ""));
    if (g) tail.push(g + " green flag" + (g > 1 ? "s" : ""));
    if (tail.length) bits.push(tail.join(", "));
    return bits.join(". ") + (bits.length ? "." : "");
  }

  // ---------------------------------------------------------------- minutes
  function fmtDate(iso) {
    var d = DATE_RE.test(iso || "") ? new Date(iso + "T12:00:00") : new Date();
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }
  function fmtDur(min) { if (!min) return ""; var h = Math.floor(min / 60), m = min % 60; return (h ? h + "h " : "") + (m ? m + "m" : "").trim(); }

  function progressLines(plan) {
    return (plan && plan.milestones || []).filter(function (m) { return m.status !== "completed"; }).slice(0, 5).map(function (m) {
      var bits = [m.status === "in_progress" ? "in progress" : "not started"];
      if (m.percentComplete != null) bits.push(m.percentComplete + "%");
      if (m.dueDate) bits.push("due " + m.dueDate);
      return { title: m.title, text: bits.join(" · ") };
    });
  }

  function sections(call, ctx) {
    var notes = call.notes || [], plan = ctx.plan;
    var owed = [];
    (plan && plan.modules || []).forEach(function (m) {
      m.openQuestions.filter(function (q) { return q.owner === "customer" && q.blocking; }).slice(0, 3).forEach(function (q) { owed.push((m.module ? m.module + ": " : "") + q.text); });
    });
    return {
      tldr: call.tldr || autoTldr(call, ctx),
      green: pick(notes, "green"), red: pick(notes, "red"), escalate: pick(notes, "escalate"),
      decisions: pick(notes, "decision"), actions: pick(notes, "action"), questions: pick(notes, "question"),
      owed: owed.slice(0, 6), progress: progressLines(plan), next: call.nextAgenda || [],
      covered: (call.agenda || []).filter(function (a) { return a.status === "covered"; }).map(function (a) { return a.title; }),
      notCovered: (call.agenda || []).filter(function (a) { return a.status !== "covered"; }).map(function (a) {
        var r = s((call.reasons || {})[a.id]); return a.title + (r ? " — " + r : "");
      }),
      followUp: call.followUp && DATE_RE.test(call.followUp.date || "") ? fmtDate(call.followUp.date) + (call.followUp.text ? ": " + call.followUp.text : "") : ""
    };
  }

  function line(n, withOwner) {
    return n.text + (withOwner && n.owner ? " (" + n.owner + ")" : "") + (n.module ? " [" + n.module + "]" : "");
  }

  function buildMoM(call, ctx) {
    var sc = sections(call, ctx), eng = (ctx.plan && ctx.plan.engagement) || {};
    var customer = eng.customer || call.customer || "Customer";
    var md = ["# " + customer + " — Minutes of meeting", "",
      "**Date:** " + fmtDate(call.date) + (call.minutes ? " · **Duration:** " + fmtDur(call.minutes) : ""),
      (call.attendees && call.attendees.length ? "**Attendees:** " + call.attendees.join(", ") : ""),
      (eng.psEngineer ? "**Harness:** " + eng.psEngineer : ""), ""].filter(function (l, i, a) { return l !== "" || a[i - 1] !== ""; });
    var sec = function (title, rows) { if (rows && rows.length) { md.push("## " + title); rows.forEach(function (r) { md.push("- " + r); }); md.push(""); } };
    if (sc.tldr) { md.push("## Summary", sc.tldr, ""); }
    sec("🟢 Green flags", sc.green.map(function (n) { return line(n); }));
    sec("🔴 Red flags", sc.red.map(function (n) { return line(n); }));
    sec("🚨 Escalations", sc.escalate.map(function (n) { return line(n); }));
    sec("Worked on", sc.covered);
    sec("Planned but not covered (and why)", sc.notCovered);
    sec("Decisions", sc.decisions.map(function (n) { return line(n); }));
    sec("Action items", sc.actions.map(function (n) { return line(n, true); }));
    sec("Open questions", sc.questions.map(function (n) { return line(n); }));
    sec("Customer still owes", sc.owed);
    sec("Progress", sc.progress.map(function (p) { return p.title + " — " + p.text; }));
    sec("Next call agenda", sc.next);
    if (sc.followUp) md.push("**Follow-up:** " + sc.followUp, "");
    return md.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  // Slack mrkdwn: only &, < and > are special in user text.
  function esc(str) { return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function aeTag(eng) {
    if (eng.aeSlackId && /^[UW][A-Z0-9]{6,}$/.test(eng.aeSlackId)) return "<@" + eng.aeSlackId + ">";
    return eng.aeName ? "@" + esc(eng.aeName) : "";
  }

  function buildSlack(call, ctx) {
    var sc = sections(call, ctx), eng = (ctx.plan && ctx.plan.engagement) || {};
    var customer = eng.customer || call.customer || "Customer";
    var ae = aeTag(eng);
    var bullet = function (rows) { return rows.map(function (r) { return "• " + esc(r); }).join("\n"); };
    var blocks = [];
    var header = "📞 " + customer + " — call recap · " + fmtDate(call.date);
    blocks.push({ type: "header", text: { type: "plain_text", text: clip(header, 150), emoji: true } });
    var ctxBits = [];
    if (call.minutes) ctxBits.push("⏱ " + fmtDur(call.minutes));
    if (eng.psEngineer) ctxBits.push("Harness: " + esc(eng.psEngineer));
    if (call.attendees && call.attendees.length) ctxBits.push("With: " + esc(call.attendees.slice(0, 5).join(", ")));
    ctxBits.push(sc.escalate.length ? "🚨 " + sc.escalate.length + " escalation" + (sc.escalate.length > 1 ? "s" : "") : "No escalations");
    blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: ctxBits.join("  ·  ") }] });
    var add = function (title, rows, tag) {
      if (!rows.length) return;
      var text = "*" + title + "*" + (tag ? "  " + tag : "") + "\n" + bullet(rows);
      blocks.push({ type: "section", text: { type: "mrkdwn", text: text.length > 2900 ? text.slice(0, 2890) + "…" : text } });
    };
    if (sc.tldr) blocks.push({ type: "section", text: { type: "mrkdwn", text: "*TL;DR*\n" + esc(sc.tldr) } });
    add("🚨 Escalations", sc.escalate.map(function (n) { return line(n); }), ae ? "cc " + ae : "");
    add("🔴 Red flags", sc.red.map(function (n) { return line(n); }), !sc.escalate.length && ae ? "cc " + ae : "");
    add("🟢 Green flags", sc.green.map(function (n) { return line(n); }));
    add("🛠 Worked on", sc.covered);
    add("⏸ Planned, not covered", sc.notCovered);
    add("✅ Decisions", sc.decisions.map(function (n) { return line(n); }));
    add("📌 Actions", sc.actions.map(function (n) { return line(n, true); }));
    add("❓ Customer still owes", sc.owed);
    add("🗺 Progress", sc.progress.map(function (p) { return p.title + " — " + p.text; }));
    add("➡️ Next call", sc.next);
    if (sc.followUp) blocks.push({ type: "section", text: { type: "mrkdwn", text: "*📅 Follow-up*\n" + esc(sc.followUp) } });
    if (ae && !sc.escalate.length && !sc.red.length) blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: "FYI " + ae }] });
    var flat = blocks.map(function (b) {
      if (b.type === "header") return "*" + b.text.text + "*";
      if (b.type === "context") return b.elements[0].text;
      return b.text.text;
    }).join("\n\n");
    return { text: flat, payload: { text: clip(header, 150), blocks: blocks.slice(0, 48) } };
  }

  // ------------------------------------------------------------ follow-ups
  var REASONS = ["Ran out of time", "Customer not ready", "Waiting on customer access", "Blocked on Harness (bug or feature)", "Deprioritised by the customer", "Needs another stakeholder", "Moved to async"];

  function buildFollowUpEmail(call, ctx) {
    var sc = sections(call, ctx), eng = (ctx.plan && ctx.plan.engagement) || {};
    var customer = eng.customer || "team";
    var out = ["Subject: " + customer + " × Harness — recap of " + fmtDate(call.date) + (sc.followUp ? " and next steps" : ""), "",
      "Hi " + customer + " team,", "", "Thanks for the time today. A quick recap:", ""];
    var sec = function (t, rows) { if (rows.length) { out.push(t); rows.forEach(function (r) { out.push("  • " + r); }); out.push(""); } };
    if (sc.tldr) out.push(sc.tldr, "");
    sec("What we worked on", sc.covered);
    sec("Not covered today (we'll pick these up)", sc.notCovered);
    sec("Actions", sc.actions.map(function (n) { return line(n, true); }));
    sec("Still needed from your side", sc.owed);
    if (sc.followUp) out.push("Next session: " + sc.followUp, "");
    out.push("Best,", eng.psEngineer || "");
    return out.join("\n").trim() + "\n";
  }

  // A one-event calendar file for the follow-up (all-day when there is no time).
  function buildFollowUpICS(call, ctx) {
    var f = call.followUp || {};
    if (!DATE_RE.test(f.date || "")) return "";
    var eng = (ctx.plan && ctx.plan.engagement) || {};
    var d = f.date.replace(/-/g, ""), next = new Date(f.date + "T12:00:00"); next.setDate(next.getDate() + 1);
    var icsEsc = function (t) { return String(t || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;"); };
    var desc = [f.text].concat((call.nextAgenda || []).map(function (t) { return "- " + t; })).filter(Boolean).join("\n");
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Harness PS//Call Companion//EN", "BEGIN:VEVENT",
      "UID:" + (call.id || uid("f")) + "-followup@harness-companion",
      "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"),
      "DTSTART;VALUE=DATE:" + d, "DTEND;VALUE=DATE:" + ymd(next).replace(/-/g, ""),
      "SUMMARY:" + icsEsc((eng.customer || "Customer") + " × Harness follow-up"),
      "DESCRIPTION:" + icsEsc(desc), "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  }

  // The status update posted on the Kantata project (plain text; Kantata posts do not render markdown).
  function buildKantataPost(call, ctx) {
    var sc = sections(call, ctx);
    var out = ["Call " + (call.n ? "#" + call.n + " " : "") + "on " + call.date + (call.minutes ? " (" + fmtDur(Math.round(call.minutes)) + ")" : "")];
    if (sc.tldr) out.push(sc.tldr);
    var sec = function (t, rows) { if (rows.length) { out.push(""); out.push(t + ":"); rows.slice(0, 8).forEach(function (r) { out.push("- " + r); }); } };
    sec("Worked on", sc.covered);
    sec("Not covered, and why", sc.notCovered);
    sec("Decisions", sc.decisions.map(function (n) { return n.text; }));
    sec("Actions", sc.actions.map(function (n) { return line(n, true); }));
    sec("Risks", sc.red.concat(sc.escalate).map(function (n) { return n.text; }));
    if (sc.followUp) { out.push(""); out.push("Follow-up: " + sc.followUp); }
    var txt = out.join("\n");
    return txt.length > 4000 ? txt.slice(0, 3999) + "…" : txt;
  }

  // --------------------------------------------------------------------- AI
  function buildAIPrompt(call, ctx) {
    var eng = (ctx.plan && ctx.plan.engagement) || {};
    var agenda = (call.agenda || []).map(function (a) { return "- [" + (a.status || "open") + "] " + a.title; }).join("\n") || "(none)";
    var notes = (call.notes || []).map(function (n) { return "- " + KIND_LABEL[n.kind] + (n.module ? " [" + n.module + "]" : "") + ": " + n.text; }).join("\n") || "(none)";
    return [
      "You are a Harness professional-services engineer's note-taker. Summarize the customer call below.",
      "Customer: " + (eng.customer || call.customer || "unknown") + " · Date: " + (call.date || ymd(new Date())),
      "",
      "Agenda we planned:", agenda, "",
      "Notes already captured:", notes, "",
      "Transcript or raw notes:", '"""', (call.transcript || "(none)").slice(0, 60000), '"""', "",
      "Return ONLY one JSON object (no prose) with this exact shape:",
      '{"schema":"' + AI_SCHEMA + '","tldr":"2-3 sentences","decisions":["..."],"actions":[{"text":"...","owner":"name","due":"YYYY-MM-DD or empty"}],',
      '"redFlags":["..."],"greenFlags":["..."],"escalations":["only things the AE must act on"],"openQuestions":["..."],"nextAgenda":["..."]}',
      "Rules: be specific and short; do not invent facts; leave arrays empty rather than guessing."
    ].join("\n");
  }

  function parseAIResult(text) {
    var body = String(text || "");
    var fence = body.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) body = fence[1];
    var a = body.indexOf("{"), b = body.lastIndexOf("}");
    if (a < 0 || b <= a) return { ok: false, errors: ["No JSON object found in that text."] };
    var p = parseJson(body.slice(a, b + 1));
    if (!p.ok) return { ok: false, errors: [p.error] };
    var v = p.value;
    if (v.schema !== AI_SCHEMA) return { ok: false, errors: ['Expected schema "' + AI_SCHEMA + '".'] };
    var arr = function (x) { return (Array.isArray(x) ? x : []).map(function (i) { return isObj(i) ? s(i.text) : s(i); }).filter(Boolean); };
    var notes = [];
    var push = function (kind, rows) { rows.forEach(function (t) { notes.push({ id: uid("a"), kind: kind, text: t, module: detectModule(t), owner: "", source: "ai" }); }); };
    push("decision", arr(v.decisions));
    (Array.isArray(v.actions) ? v.actions : []).forEach(function (x) {
      var t = isObj(x) ? s(x.text) : s(x); if (!t) return;
      notes.push({ id: uid("a"), kind: "action", text: t + (isObj(x) && DATE_RE.test(x.due || "") ? " (by " + x.due + ")" : ""), module: detectModule(t), owner: isObj(x) ? s(x.owner) : "", source: "ai" });
    });
    push("red", arr(v.redFlags)); push("green", arr(v.greenFlags)); push("escalate", arr(v.escalations)); push("question", arr(v.openQuestions));
    return { ok: true, tldr: s(v.tldr), notes: notes, nextAgenda: arr(v.nextAgenda), errors: [] };
  }


  // ---- Live capture helpers (dictation + Meet captions) ----
  // Captions are progressive: Meet keeps rewriting the same utterance as the speaker talks, so a
  // new snapshot that extends (or trims) the last line from the same speaker replaces it.
  var CUE_RE = /\b(?:ready to summari[sz]e|let'?s summari[sz]e(?: the call)?|summari[sz]e the call)\b/i;
  function hasSummarizeCue(text) { return CUE_RE.test(String(text || "")); }
  function liveAppend(transcript, speaker, text) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return String(transcript || "");
    var who = String(speaker || "").replace(/[:\n]/g, " ").trim();
    var line = (who ? who + ": " : "") + t;
    var lines = String(transcript || "").split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    var last = lines.length ? lines[lines.length - 1] : "";
    if (last) {
      var prefix = who ? who + ": " : "";
      var sameSpeaker = who ? last.indexOf(prefix) === 0 : !/^[^:]{1,40}: /.test(last);
      if (sameSpeaker) {
        var body = last.slice(prefix.length), a = body.toLowerCase(), b = t.toLowerCase();
        if (a === b || a.indexOf(b) === 0 && b.length >= a.length - 3) return lines.join("\n") + "\n";
        if (b.indexOf(a) === 0 || a.indexOf(b) === 0) { lines[lines.length - 1] = line; return lines.join("\n") + "\n"; }
      }
    }
    lines.push(line);
    return lines.join("\n") + "\n";
  }

  var api = {
    PLAN_SCHEMA: PLAN_SCHEMA, AI_SCHEMA: AI_SCHEMA, NOTE_KINDS: NOTE_KINDS, KIND_LABEL: KIND_LABEL, MODULES: MODULES,
    detectModule: detectModule, validatePlan: validatePlan, mergePlan: mergePlan, parseKantata: parseKantata,
    buildAgenda: buildAgenda, agendaMinutes: agendaMinutes, extractFromTranscript: extractFromTranscript,
    parseICS: parseICS, parseTimeRange: parseTimeRange, pickEvent: pickEvent, roundHours: roundHours, buildTimeEntry: buildTimeEntry, guessMilestone: guessMilestone,
    missingUpdates: missingUpdates, finalizeCall: finalizeCall, autoTldr: autoTldr, buildMoM: buildMoM,
    buildSlack: buildSlack, buildFollowUpEmail: buildFollowUpEmail, buildFollowUpICS: buildFollowUpICS, buildKantataPost: buildKantataPost, REASONS: REASONS,
    parseAnswers: parseAnswers, planFromCustomer: planFromCustomer, segmentMinutes: segmentMinutes, fmtDate: fmtDate, fmtDur: fmtDur, clip: clip, esc: esc, aeTag: aeTag,
    buildAIPrompt: buildAIPrompt, parseAIResult: parseAIResult, uid: uid, ymd: ymd, liveAppend: liveAppend, hasSummarizeCue: hasSummarizeCue
  };
  root.HACore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
