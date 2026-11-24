// Harness Call Companion — side panel UI (v2).
// An extension page. It keeps everything in chrome.storage.local (companion-store.js) and only talks to
// the network when you press a button that says so:
//   Discover    injects discover-reader.js into your Harness tab (read-only, your own session)
//   Kantata     api.mavenlink.com with your token, after a confirm dialog
//   Slack       your channel webhook, after a confirm dialog
//   Ask Claude  api.anthropic.com with your key (optional; the offline KB answers first)
(function () {
  "use strict";
  var C = window.HACore, S = window.HACompanion.store, D = window.HADiscover, A = window.HAAsk, KB = window.HAKB || {};
  var $ = function (id) { return document.getElementById(id); };
  var view = $("view");

  var st = null;          // stored state (store v2)
  var key = "";           // active customer key
  var acct = "";          // Harness account in the active tab
  var tab = "agenda";
  var tr = {              // transient UI state, never saved
    kind: "note", module: "", wrapView: "slack", importMsg: null, suggestions: [], aiText: "", aiMsg: null,
    editing: null, formMsg: null, ask: "", askRes: [], claude: null, heard: [], heardSeen: 0,
    disc: null, discFilter: "gaps", discOpen: {}, openCall: "", kantataMsg: null
  };
  var saveTimer = null, tickTimer = null;

  // ---------------------------------------------------------------- helpers
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v == null) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else if (k === "checked" || k === "disabled" || k === "hidden" || k === "selected") el[k] = !!v;
      else el.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { append(el, x); });
    else el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove("show"); }, 2200);
  }
  function copy(text, label) {
    var done = function () { toast(label || "Copied"); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
    function fallback() {
      var ta = h("textarea", { value: text, style: "position:fixed;opacity:0" });
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast("Copy failed"); }
      ta.remove();
    }
  }
  function download(name, text, type) {
    var a = h("a", { href: URL.createObjectURL(new Blob([text], { type: type || "text/markdown" })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function openUrl(url) {
    if (!/^(https?:|chrome-extension:|\/)/i.test(url || "")) return toast("Add a valid link in Setup");
    if (chrome.tabs && chrome.tabs.create) chrome.tabs.create({ url: url }); else window.open(url, "_blank", "noopener");
  }
  function openGuide(sec) { openUrl(chrome.runtime.getURL("guide/architecture.html" + (sec ? "#" + sec : ""))); }
  function modal(content) {
    var m = $("modal"); m.textContent = ""; m.hidden = false;
    m.appendChild(h("div", { class: "box", role: "dialog", "aria-modal": "true" }, content));
    return function close() { m.hidden = true; m.textContent = ""; };
  }
  function confirmBox(title, text, okLabel, onOk, danger) {
    var close; close = modal([h("h2", { text: title }), text ? h("div", { class: "muted small", text: text }) : null,
      h("div", { class: "row", style: "margin-top:12px" },
        h("button", { class: "btn", text: "Cancel", onclick: function () { close(); } }),
        h("button", { class: "btn " + (danger ? "danger" : "pri"), text: okLabel, onclick: function () { close(); onOk(); } }))]);
  }
  function field(label, input, hint) { return [h("label", { class: "f", text: label }), input, hint ? h("div", { class: "hint", text: hint }) : null]; }
  function ago(iso) {
    var m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!isFinite(m)) return "";
    return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago";
  }
  function clock(min) { var s = Math.max(0, Math.round(min * 60)), m = Math.floor(s / 60); return Math.floor(m / 60) + ":" + ("0" + (m % 60)).slice(-2) + ":" + ("0" + (s % 60)).slice(-2); }
  // Network calls outside the default host need an optional permission, asked inside the click.
  function needOrigins(origins) {
    if (!origins.length || !(chrome.permissions && chrome.permissions.request)) return Promise.resolve(true);
    return chrome.permissions.request({ origins: origins });
  }

  // ------------------------------------------------------------------ state
  function cust() { return (st && st.customers[key]) || null; }
  function gcfg() { return (st && st.config && st.config.global) || {}; }
  function call() { return S.currentCall(st, key); }
  function calls() { return S.callsOf(st, key); }
  function hist() { return S.historyOf(st, key); }
  function commitments() { return window.__cmPack || null; }
  function lastDiscover() { return ((st.discover || {})[key] || [])[0] || null; }
  function effectivePlan() {
    var c = cust(); if (!c) return null;
    var p = C.planFromCustomer(c, st.plans[key] || null);
    if (!p.engagement.psEngineer && gcfg().myName) p.engagement.psEngineer = gcfg().myName;
    return p;
  }
  function ctx() { return { plan: effectivePlan(), history: hist(), commitments: commitments(), now: new Date() }; }

  // A new call starts from the plan, the last wrap-up and the last Discover gaps.
  function makeCall() {
    var n = S.nextCallNumber(st, key);
    var c = S.newCallRecord(n);
    c.agenda = C.buildAgenda(ctx()).map(function (a) { a.status = "open"; return a; });
    var snap = lastDiscover(), have = {};
    c.agenda.forEach(function (a) { have[a.title.toLowerCase()] = 1; });
    if (snap) D.toAgenda(snap.rows).forEach(function (g, i) {
      if (have[g.title.toLowerCase()]) return;
      c.agenda.push({ id: "d" + i + "-" + C.uid("g"), kind: "drift", priority: 6, title: g.title, detail: g.why, module: C.detectModule(g.title), estMin: 5, status: "open", kb: g.kb });
    });
    return c;
  }
  function ensureCall() {
    if (!key || !cust() || call()) return;
    S.putCall(st, key, makeCall());
    persist(true);
  }
  function persist(now) {
    clearTimeout(saveTimer);
    var k = key;
    var go = function () {
      return S.update(function (s) {
        s.calls[k] = st.calls[k] || [];
        if (st.current[k]) s.current[k] = st.current[k]; else delete s.current[k];
        s.active = k;
      });
    };
    if (now) return go();
    saveTimer = setTimeout(go, 250);
    return Promise.resolve();
  }
  function saveCurrent() { var c = call(); if (c) S.putCall(st, key, c); }
  function loadCommitments() {
    window.__cmPack = null;
    var c = cust();
    if (!(window.HACommit && HACommit.store) || !c) return Promise.resolve();
    return HACommit.store.forAccount(c.harnessAccountId || "").then(function (hit) { window.__cmPack = hit ? hit.entry.pack : null; }, function () {});
  }
  function reload() {
    return S.load().then(function (fresh) { st = fresh; if (!cust()) key = S.pickKey(st, acct); return loadCommitments(); });
  }

  function activeTab() {
    return chrome.tabs.query({ active: true, currentWindow: true }).then(function (r) { return r && r[0]; }, function () { return null; });
  }
  function accountOf(url) {
    var m = String(url || "").match(/\/account\/([A-Za-z0-9_-]{4,64})/);
    return m ? m[1] : "";
  }

  function boot() {
    return Promise.all([S.load(), activeTab(), chrome.storage.local.get(["haPanelIntent"]).catch(function () { return {}; })]).then(function (r) {
      st = r[0];
      var t = r[1];
      acct = t ? accountOf(t.url) : "";
      key = S.pickKey(st, acct);
      var intent = r[2] && r[2].haPanelIntent;
      var q = new URLSearchParams(location.search).get("tab");
      if (q) tab = q;
      else if (intent && Date.now() - intent.at < 15000) { tab = intent.tab || tab; tr.autoDiscover = intent.tab === "discover"; }
      if (!Object.keys(st.customers).length) tab = "setup";
      return loadCommitments();
    }).then(function () {
      ensureCall(); render(); startTick();
      if (tr.autoDiscover) { tr.autoDiscover = false; runDiscover(); }
    });
  }

  // ----------------------------------------------------------------- header
  var TABS = [["agenda", "Agenda"], ["notes", "Notes"], ["ask", "Ask"], ["discover", "Discover"], ["wrap", "Wrap-up"], ["calls", "Calls"], ["setup", "Setup"]];
  function renderHeader() {
    var sel = $("cust"); sel.textContent = "";
    var keys = Object.keys(st.customers).sort(function (a, b) { return st.customers[a].name.localeCompare(st.customers[b].name); });
    if (!keys.length) sel.appendChild(h("option", { value: "", text: "No customer yet" }));
    keys.forEach(function (k) { sel.appendChild(h("option", { value: k, text: st.customers[k].name, selected: k === key })); });
    sel.appendChild(h("option", { value: "__add", text: "+ New customer…" }));
    var c = cust(), cl = call();
    var parts = [];
    if (c) parts.push(c.harnessAccountId ? "Account " + c.harnessAccountId : "No Harness account linked");
    if (cl) parts.push("Call " + cl.n);
    if (acct && c && c.harnessAccountId && acct !== c.harnessAccountId) parts.push("tab is on " + acct);
    $("sub").textContent = c ? parts.join(" · ") : "Create a customer to start";
    var counts = {
      agenda: cl ? cl.agenda.filter(function (a) { return a.status === "open"; }).length : 0,
      notes: cl ? cl.notes.length : 0,
      ask: Math.max(0, tr.heard.length - tr.heardSeen),
      discover: lastDiscover() ? lastDiscover().summary.no + lastDiscover().summary.overdue : 0
    };
    var nav = $("tabs"); nav.textContent = "";
    TABS.forEach(function (t) {
      var b = h("button", { role: "tab", "data-tab": t[0], "aria-selected": t[0] === tab ? "true" : "false", text: t[1] });
      if (counts[t[0]]) b.appendChild(h("span", { class: "dot" + (t[0] === "ask" || t[0] === "discover" ? " hot" : ""), text: String(counts[t[0]]) }));
      nav.appendChild(b);
    });
    renderTimer();
  }

  function liveMinutes(cl) { return C.segmentMinutes(cl.segments, Date.now()); }
  function renderTimer() {
    var t = $("timer"); t.textContent = "";
    var cl = call(); if (!cl) return;
    if (cl.status === "live") {
      t.appendChild(h("span", { class: "clock live", id: "clock", text: clock(liveMinutes(cl)) }));
      t.appendChild(h("button", { class: "btn sm", text: "Pause", title: "Pause this call; Resume continues the same call", onclick: pauseCall }));
      t.appendChild(h("button", { class: "btn sm pri", text: "End", onclick: confirmEnd }));
    } else if (cl.status === "paused") {
      t.appendChild(h("span", { class: "clock", text: "Paused " + clock(liveMinutes(cl)) }));
      t.appendChild(h("button", { class: "btn sm pri", text: "Resume", onclick: resumeCall }));
      t.appendChild(h("button", { class: "btn sm", text: "End", onclick: endCall }));
    } else if (cl.status === "ended") {
      t.appendChild(h("span", { class: "clock", text: C.fmtDur(cl.minutes) }));
      t.appendChild(h("button", { class: "btn sm", text: "Resume", title: "Reopen this same call", onclick: resumeCall }));
      t.appendChild(h("button", { class: "btn sm pri", text: "Wrap up", onclick: function () { tab = "wrap"; render(); } }));
    } else {
      t.appendChild(h("button", { class: "btn sm pri", text: "Start call " + cl.n, title: "Starts the timer for this call. It is not an audio recorder.", onclick: startCall }));
    }
  }
  function startTick() {
    clearInterval(tickTimer);
    tickTimer = setInterval(function () { var cl = call(), el = $("clock"); if (cl && el && cl.status === "live") el.textContent = clock(liveMinutes(cl)); }, 1000);
  }
  function startCall() {
    var cl = call(); cl.segments = [{ start: new Date().toISOString(), end: "" }]; cl.status = "live"; cl.date = C.ymd(new Date());
    persist(true); render();
  }
  function closeSeg(cl) { var sg = cl.segments[cl.segments.length - 1]; if (sg && !sg.end) sg.end = new Date().toISOString(); }
  function pauseCall() { var cl = call(); closeSeg(cl); cl.status = "paused"; persist(true); render(); }
  function resumeCall() { var cl = call(); cl.segments.push({ start: new Date().toISOString(), end: "" }); cl.status = "live"; persist(true); render(); }
  function confirmEnd() {
    var cl = call();
    if (liveMinutes(cl) >= 1) return endCall();
    confirmBox("End the call now?", "It has run for under a minute.", "End call", endCall);
  }
  function endCall() {
    var cl = call(); closeSeg(cl); cl.status = "ended";
    if (!cl.minutesSource || cl.minutesSource === "timer") { cl.minutes = Math.max(1, Math.round(liveMinutes(cl))); cl.minutesSource = "timer"; }
    persist(true); tab = "wrap"; render();
  }

  function render() {
    if (!st) return;
    ensureCall();
    renderHeader();
    var keep = document.activeElement && document.activeElement.id;
    view.textContent = "";
    if (tab === "setup" || !cust()) view.appendChild(renderSetup());
    else if (tab === "agenda") view.appendChild(renderAgenda());
    else if (tab === "notes") view.appendChild(renderNotes());
    else if (tab === "ask") view.appendChild(renderAsk());
    else if (tab === "discover") view.appendChild(renderDiscover());
    else if (tab === "calls") view.appendChild(renderCalls());
    else view.appendChild(renderWrap());
    if (keep && $(keep) && keep !== "cust") $(keep).focus();
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#tabs button");
    if (b) { tab = b.dataset.tab; if (tab === "ask") tr.heardSeen = tr.heard.length; render(); }
  });
  $("cust").addEventListener("change", function (e) {
    if (e.target.value === "__add") { tr.editing = "new"; tab = "setup"; render(); return; }
    key = e.target.value; tr.disc = null; S.setActive(key); loadCommitments().then(render);
  });
  // Follow the Harness tab: another known account switches the panel, unless a call is running.
  function followTab() {
    if (!st) return;
    activeTab().then(function (t) {
      if (!t || !t.url) return;
      var a = accountOf(t.url);
      if (!a || a === acct) return;
      acct = a;
      var cl = call(), busy = cl && (cl.status === "live" || cl.status === "paused");
      var k = S.pickKey({ customers: st.customers, active: "" }, a);
      var known = k && (st.customers[k].harnessAccountId === a || k === a);
      if (known && k !== key && !busy) { key = k; tr.disc = null; S.setActive(key); loadCommitments().then(render); }
      else render();
    });
  }
  try {
    if (chrome.tabs.onActivated) chrome.tabs.onActivated.addListener(followTab);
    if (chrome.tabs.onUpdated) chrome.tabs.onUpdated.addListener(function (id, info) { if (info.url || info.status === "complete") followTab(); });
    if (chrome.storage.onChanged) chrome.storage.onChanged.addListener(function (ch) {
      var it = ch.haPanelIntent && ch.haPanelIntent.newValue;
      if (it && Date.now() - it.at < 15000) { tab = it.tab || tab; render(); if (it.tab === "discover") runDiscover(); }
    });
  } catch (e) {}

  // Unknown Harness account in the tab: offer to create the customer from it.
  function accountBanner() {
    if (!acct) return null;
    var known = Object.keys(st.customers).some(function (k) { return st.customers[k].harnessAccountId === acct; });
    if (known) return null;
    return h("div", { class: "banner info" }, "This tab is on Harness account ", h("b", { text: acct }), " which has no customer yet. ",
      h("button", { class: "btn sm pri", text: "Create customer", onclick: function () { tr.editing = "new"; tr.prefill = { harnessAccountId: acct }; tab = "setup"; render(); } }));
  }

  // ----------------------------------------------------------------- agenda
  var KIND_CHIP = { carryover: ["Carry-over", "info"], blocked: ["Customer owes", "red"], behind: ["Behind", "red"], soon: ["Due soon", "warn"], discovery: ["Discovery", "info"], drift: ["Gap found", "warn"], custom: ["Added", ""] };

  function renderAgenda() {
    var cl = call(), box = h("div");
    var ab = accountBanner(); if (ab) box.appendChild(ab);
    if (cl.status === "finished") return box;
    var open = cl.agenda.filter(function (a) { return a.status === "open"; });
    var total = C.agendaMinutes(cl.agenda.filter(function (a) { return a.status !== "skipped"; }));
    var h0 = hist()[0], snap = lastDiscover();
    box.appendChild(h("div", { class: "card" },
      h("div", { class: "row" },
        h("div", { class: "grow" },
          h("h2", { text: "Call " + cl.n + " agenda" }),
          h("div", { class: "muted small", text: open.length + " open · about " + total + " min" + (h0 ? " · picks up from " + C.fmtDate(h0.date) : " · first call") + (snap ? " · Discover " + ago(snap.at) : "") })),
        h("button", { class: "btn sm", text: "Rebuild", title: "Re-derive from plan, last call and Discover; keeps your marks", onclick: rebuildAgenda }))));
    var list = h("div", { class: "card" });
    if (!cl.agenda.length) list.appendChild(h("div", { class: "empty", text: "Nothing to cover yet. Add an item below, run Discover, or fill the customer's milestones in Setup." }));
    cl.agenda.forEach(function (it) { list.appendChild(agendaRow(it)); });
    box.appendChild(list);
    var inp = h("input", { type: "text", id: "agenda-add", placeholder: "Add an agenda item and press Enter" });
    var add = function () {
      var t = inp.value.trim(); if (!t) return;
      cl.agenda.push({ id: C.uid("c"), kind: "custom", priority: 5, title: t, detail: "", module: C.detectModule(t), estMin: 5, status: "open" });
      persist(); render();
    };
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") add(); });
    box.appendChild(h("div", { class: "card" }, h("div", { class: "row" }, h("div", { class: "grow" }, inp), h("button", { class: "btn", text: "Add", onclick: add }))));
    return box;
  }
  function agendaRow(it) {
    var chip = KIND_CHIP[it.kind] || ["", ""];
    var setStatus = function (s) { it.status = it.status === s ? "open" : s; persist(); render(); };
    return h("div", { class: "item " + (it.status === "covered" ? "done" : it.status === "skipped" ? "skipped" : "") },
      h("div", { class: "body" },
        h("div", { class: "row" }, chip[0] ? h("span", { class: "chip " + chip[1], text: chip[0] }) : null, it.module ? h("span", { class: "chip", text: it.module }) : null),
        h("div", { class: "ttl", text: it.title }),
        it.detail ? h("div", { class: "det", text: it.detail }) : null,
        h("div", { class: "acts" },
          h("button", { class: "btn sm" + (it.status === "covered" ? " pri" : ""), text: it.status === "covered" ? "Covered ✓" : "Covered", onclick: function () { setStatus("covered"); } }),
          h("button", { class: "btn sm", text: it.status === "skipped" ? "Not covered ✓" : "Not covered", onclick: function () { setStatus("skipped"); } }),
          h("button", { class: "btn sm", text: "Note", onclick: function () { tr.module = it.module || ""; tab = "notes"; render(); } }),
          h("button", { class: "btn sm", text: "Ask", title: "Look this up in the KB", onclick: function () { tr.ask = it.title; doSearch(); tab = "ask"; render(); } }),
          it.kind === "custom" ? h("button", { class: "btn sm danger", text: "Remove", onclick: function () { var cl = call(); cl.agenda = cl.agenda.filter(function (a) { return a !== it; }); persist(); render(); } }) : null)));
  }
  function rebuildAgenda() {
    var cl = call(), old = {};
    cl.agenda.forEach(function (a) { old[a.title] = a; });
    var fresh = makeCall().agenda.map(function (a) { if (old[a.title]) a.status = old[a.title].status; return a; });
    var customs = cl.agenda.filter(function (a) { return a.kind === "custom"; });
    cl.agenda = fresh.concat(customs);
    persist(); render(); toast("Agenda rebuilt");
  }

  // ------------------------------------------------------------------ notes
  var KIND_ORDER = ["decision", "action", "red", "green", "question", "escalate", "note"];
  var KIND_CLASS = { red: "red", escalate: "red", green: "green", action: "info", decision: "info", question: "warn", note: "" };
  function moduleSelect(value) {
    var sel = h("select", { "aria-label": "Module" }, h("option", { value: "", text: "Module (auto)" }));
    C.MODULES.forEach(function (m) { sel.appendChild(h("option", { value: m.code, text: m.code, selected: m.code === value })); });
    return sel;
  }
  function renderNotes() {
    var cl = call(), box = h("div");
    var kinds = h("div", { class: "kinds", role: "group", "aria-label": "Note type" });
    KIND_ORDER.forEach(function (k) {
      kinds.appendChild(h("button", { text: C.KIND_LABEL[k], "aria-pressed": tr.kind === k ? "true" : "false", onclick: function () { tr.kind = k; render(); } }));
    });
    var txt = h("input", { type: "text", id: "note-text", placeholder: "What was said or decided. Enter adds it.", "aria-label": "Note text" });
    var mod = moduleSelect(tr.module || "");
    var owner = h("input", { type: "text", placeholder: "Owner", "aria-label": "Owner" });
    var add = function () {
      var t = txt.value.trim(); if (!t) return;
      cl.notes.push({ id: C.uid("n"), kind: tr.kind, text: t, module: mod.value || C.detectModule(t), owner: tr.kind === "action" ? owner.value.trim() : "", source: "manual", at: new Date().toISOString() });
      tr.module = ""; persist(); render();
      if ($("note-text")) $("note-text").focus();
    };
    txt.addEventListener("keydown", function (e) { if (e.key === "Enter") add(); });
    box.appendChild(h("div", { class: "card" }, h("h2", { text: "Capture" }), kinds, txt,
      h("div", { class: "row", style: "margin-top:6px" }, h("div", { class: "grow" }, mod), tr.kind === "action" ? h("div", { class: "grow" }, owner) : null, h("button", { class: "btn pri", text: "Add", onclick: add }))));
    var list = h("div", { class: "card" }, h("h2", { text: "Captured (" + cl.notes.length + ")" }));
    if (!cl.notes.length) list.appendChild(h("div", { class: "empty", text: "Nothing yet. Add a note, use Live capture, or paste a transcript." }));
    cl.notes.forEach(function (n) {
      list.appendChild(h("div", { class: "item" },
        h("div", { class: "body" },
          h("div", { class: "row" }, h("span", { class: "chip " + (KIND_CLASS[n.kind] || ""), text: C.KIND_LABEL[n.kind] }), n.module ? h("span", { class: "chip", text: n.module }) : null, n.owner ? h("span", { class: "muted small", text: "→ " + n.owner }) : null),
          h("div", { class: "ttl", text: n.text })),
        h("button", { class: "btn sm danger", text: "×", "aria-label": "Remove note", onclick: function () { cl.notes = cl.notes.filter(function (x) { return x !== n; }); persist(); render(); } })));
    });
    box.appendChild(list);
    box.appendChild(liveCard());
    box.appendChild(transcriptCard());
    box.appendChild(aiCard());
    return box;
  }
  function accept(sg) {
    call().notes.push({ id: C.uid("n"), kind: sg.kind, text: sg.text, module: sg.module || "", owner: sg.owner || "", source: "transcript", at: new Date().toISOString() });
  }
  function transcriptCard() {
    var cl = call();
    var ta = h("textarea", { id: "tx", placeholder: "Paste a transcript (Gong, Zoom, Meet). .txt, .vtt and .srt files work too.", value: cl.transcript || "" });
    ta.addEventListener("input", function () { cl.transcript = ta.value; persist(); });
    var file = h("input", { type: "file", accept: ".txt,.vtt,.srt,.md,text/plain", hidden: true });
    file.addEventListener("change", function () {
      var f = file.files[0]; if (!f) return;
      if (f.size > 4 * 1024 * 1024) return toast("File over 4 MB");
      f.text().then(function (t) { cl.transcript = t; persist(); render(); });
    });
    var run = function () {
      tr.suggestions = C.extractFromTranscript(ta.value);
      tr.heard = A.questionsIn(ta.value, 8);
      if (!tr.suggestions.length) toast("Nothing recognised. Try the AI summary below.");
      render();
    };
    var card = h("div", { class: "card" }, h("h2", { text: "Transcript" }), ta,
      h("div", { class: "row", style: "margin-top:6px" },
        h("button", { class: "btn", text: "Upload file", onclick: function () { file.click(); } }), file,
        h("button", { class: "btn pri", text: "Find notes in it", onclick: run })));
    if (tr.suggestions.length) {
      card.appendChild(h("h3", { text: tr.suggestions.length + " suggestions" }));
      card.appendChild(h("div", { class: "row" },
        h("button", { class: "btn sm pri", text: "Accept all", onclick: function () { tr.suggestions.forEach(accept); tr.suggestions = []; persist(); render(); } }),
        h("button", { class: "btn sm", text: "Clear", onclick: function () { tr.suggestions = []; render(); } })));
      tr.suggestions.forEach(function (sg) {
        card.appendChild(h("div", { class: "item" },
          h("div", { class: "body" },
            h("div", { class: "row" }, h("span", { class: "chip " + (KIND_CLASS[sg.kind] || ""), text: C.KIND_LABEL[sg.kind] }), sg.module ? h("span", { class: "chip", text: sg.module }) : null),
            h("div", { text: sg.text })),
          h("div", { class: "acts" },
            h("button", { class: "btn sm pri", text: "Add", onclick: function () { accept(sg); tr.suggestions = tr.suggestions.filter(function (x) { return x !== sg; }); persist(); render(); } }),
            h("button", { class: "btn sm", text: "×", "aria-label": "Discard", onclick: function () { tr.suggestions = tr.suggestions.filter(function (x) { return x !== sg; }); render(); } }))));
      });
    }
    return card;
  }

  // ---- Live capture: browser dictation (your mic) and Google Meet captions (everyone) ----
  var live = { rec: null, wantListen: false, meetTab: null, status: "", lastRender: 0 };
  function appendLive(speaker, text) {
    var cl = call(); if (!cl) return;
    cl.transcript = C.liveAppend(cl.transcript || "", speaker, text);
    var box = $("tx");
    if (box) { box.value = cl.transcript; box.scrollTop = box.scrollHeight; }
    var have = {}; cl.notes.forEach(function (n) { have[n.text.toLowerCase()] = 1; });
    tr.suggestions = C.extractFromTranscript(cl.transcript).filter(function (sg) { return !have[sg.text.toLowerCase()]; });
    // A customer question: answer it from the KB right away.
    var qs = A.questionsIn(speaker + ": " + text, 2);
    qs.forEach(function (q) {
      if (tr.heard.indexOf(q) >= 0) return;
      tr.heard.unshift(q); tr.heard = tr.heard.slice(0, 12);
      if (tab === "ask" && !tr.ask) { tr.ask = q; doSearch(); }
    });
    persist();
    if (C.hasSummarizeCue(text)) return readyToSummarize();
    var now = Date.now(), ae = document.activeElement;
    if (now - live.lastRender > 2000 && !(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.id !== "tx")) { live.lastRender = now; render(); }
  }
  function readyToSummarize() {
    var cl = call(), have = {}, added = 0;
    cl.notes.forEach(function (n) { have[n.text.toLowerCase()] = 1; });
    tr.suggestions.forEach(function (sg) { if (!have[sg.text.toLowerCase()]) { accept(sg); added++; } });
    tr.suggestions = [];
    var t = C.autoTldr(cl, ctx());
    if (t && !cl.tldr) cl.tldr = t;
    persist(true); tab = "wrap"; render();
    toast("Heard \"ready to summarize\": added " + added + " notes and a draft TL;DR.");
  }
  function startListening() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { live.status = "This browser has no speech recognition. Paste a transcript or use Meet captions."; return render(); }
    var r = new SR(); r.continuous = true; r.interimResults = false; r.lang = "en-US";
    r.onresult = function (e) { for (var i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) appendLive("Me", e.results[i][0].transcript); };
    r.onerror = function (e) {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        live.wantListen = false; live.status = "Microphone blocked. Allow it on the page that opened, then press Listen again.";
        try { chrome.tabs.create({ url: chrome.runtime.getURL("mic.html") }); } catch (x) {}
      } else if (e.error !== "no-speech" && e.error !== "aborted") live.status = "Speech error: " + e.error;
    };
    r.onend = function () { if (live.wantListen) { try { r.start(); return; } catch (x) {} } live.rec = null; live.wantListen = false; render(); };
    live.rec = r; live.wantListen = true; live.status = "Listening to your mic. Only your side is heard.";
    try { r.start(); } catch (x) { live.status = "Could not start: " + x.message; live.wantListen = false; }
    render();
  }
  function stopListening() { live.wantListen = false; if (live.rec) { try { live.rec.stop(); } catch (x) {} } live.rec = null; live.status = ""; render(); }
  function startMeet() {
    var origin = "https://meet.google.com/*";
    needOrigins([origin]).then(function (ok) {
      if (!ok) { live.status = "Permission for meet.google.com was not granted."; return render(); }
      return chrome.tabs.query({ url: origin }).then(function (tabs) {
        if (!tabs || !tabs.length) { live.status = "No Google Meet tab is open. Join the call first."; return render(); }
        var t = tabs.filter(function (x) { return x.active; })[0] || tabs[0];
        return chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["meet-captions.js"] }).then(function () {
          live.meetTab = t.id; live.status = "Reading Meet captions. Turn on CC in Meet if it is off."; render();
        });
      });
    }).catch(function (e) { live.status = "Could not attach to Meet: " + (e && e.message || e); render(); });
  }
  function stopMeet() {
    if (live.meetTab != null) { try { chrome.tabs.sendMessage(live.meetTab, { type: "hc-caption-stop" }); } catch (x) {} }
    live.meetTab = null; live.status = ""; render();
  }
  try {
    chrome.runtime.onMessage.addListener(function (m) {
      if (!m || live.meetTab == null) return;
      if (m.type === "hc-caption") appendLive(m.speaker, m.text);
      else if (m.type === "hc-caption-status") {
        var msg = !m.found ? "Meet is open but no captions are showing. Turn on CC in Meet." : (m.recent ? "" : "Captions found but quiet for a minute.");
        if (msg !== live.statusWarn) { live.statusWarn = msg; render(); }
      }
    });
  } catch (e) {}
  function liveCard() {
    var listening = !!live.rec && live.wantListen, meet = live.meetTab != null;
    return h("div", { class: "card" }, h("h2", { text: "Live capture" }),
      h("div", { class: "row" },
        h("button", { class: "btn" + (listening ? " pri" : ""), "aria-pressed": String(listening), text: listening ? "Stop listening" : "Listen (my mic)", onclick: listening ? stopListening : startListening }),
        h("button", { class: "btn" + (meet ? " pri" : ""), "aria-pressed": String(meet), text: meet ? "Stop Meet captions" : "Capture Meet captions", onclick: meet ? stopMeet : startMeet })),
      (live.status || live.statusWarn) ? h("p", { class: "small", role: "status", text: [live.status, meet ? live.statusWarn : ""].filter(Boolean).join(" ") }) : null,
      h("p", { class: "muted small", text: "Questions heard on the call are answered on the Ask tab. Say \"ready to summarize\" to jump to Wrap-up with a draft. Listen uses Chrome's speech recognition, which sends your mic audio to Google." }));
  }
  function aiCard() {
    var cl = call();
    var ta = h("textarea", { placeholder: "Paste the AI's JSON reply here", value: tr.aiText || "" });
    ta.addEventListener("input", function () { tr.aiText = ta.value; });
    return h("div", { class: "card" }, h("h2", { text: "AI summary (optional)" }),
      h("div", { class: "muted small", text: "Copy the prompt into your own AI tool, then paste its JSON reply back." }),
      h("div", { class: "row", style: "margin:8px 0" },
        h("button", { class: "btn", text: "Copy prompt", onclick: function () { copy(C.buildAIPrompt(cl, ctx()), "Prompt copied"); } }),
        h("button", { class: "btn pri", text: "Import reply", onclick: function () {
          var r = C.parseAIResult(ta.value);
          if (!r.ok) { tr.aiMsg = { ok: false, text: r.errors.join(" ") }; return render(); }
          r.notes.forEach(function (n) { cl.notes.push(n); });
          if (r.tldr && !cl.tldr) cl.tldr = r.tldr;
          if (r.nextAgenda.length) cl.nextAgenda = r.nextAgenda;
          tr.aiText = ""; tr.aiMsg = { ok: true, text: "Imported " + r.notes.length + " notes." };
          persist(true); render();
        } })), ta,
      tr.aiMsg ? h("div", { class: "small " + (tr.aiMsg.ok ? "" : "muted"), style: "margin-top:6px", text: tr.aiMsg.text }) : null);
  }

  // -------------------------------------------------------------------- ask
  var ASK_CHIP = { faq: ["Answer", "info"], practice: ["Best practice", "green"], fix: ["Fix", "warn"], guide: ["Guide", ""] };
  function doSearch() { tr.askRes = tr.ask.trim() ? A.search(tr.ask, { kb: KB, limit: 6 }) : []; tr.claude = null; }
  function renderAsk() {
    var box = h("div");
    var inp = h("input", { type: "text", id: "ask-q", placeholder: "Type the customer's question, e.g. what ports does the delegate need", value: tr.ask });
    var go = function () { tr.ask = inp.value; doSearch(); render(); };
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
    var hasKey = !!gcfg().anthropicKey;
    box.appendChild(h("div", { class: "card" }, h("h2", { text: "Ask" }),
      h("div", { class: "row" }, h("div", { class: "grow" }, inp), h("button", { class: "btn pri", text: "Answer", onclick: go })),
      h("div", { class: "row", style: "margin-top:6px" },
        h("button", { class: "btn sm", disabled: !tr.ask.trim(), text: hasKey ? "Ask Claude (docs search)" : "Ask Claude: add key in Setup", title: "Sends only the question and the customer name", onclick: hasKey ? function () { tr.ask = inp.value; askClaude(); } : function () { tab = "setup"; render(); } }),
        h("button", { class: "btn sm", text: "Open guide", onclick: function () { openGuide(""); } }),
        h("span", { class: "muted small", text: "Instant answers come from the bundled KB, offline." }))));
    if (tr.heard.length) {
      var hb = h("div", { class: "card" }, h("h2", { text: "Heard on the call" }));
      tr.heard.slice(0, 6).forEach(function (q) {
        hb.appendChild(h("button", { class: "q", text: q, onclick: function () { tr.ask = q; doSearch(); render(); } }));
      });
      box.appendChild(hb);
    }
    if (tr.claude) box.appendChild(claudeCard());
    if (tr.ask.trim() && !tr.askRes.length) box.appendChild(h("div", { class: "card empty", text: "No KB match. Try other words, or Ask Claude." }));
    tr.askRes.forEach(function (r, i) { box.appendChild(answerCard(r, i === 0)); });
    if (!tr.ask.trim()) {
      var faq = h("div", { class: "card" }, h("h2", { text: "Asked on most calls" }));
      A.FAQ.slice(0, 10).forEach(function (f) { faq.appendChild(h("button", { class: "q", text: f.q, onclick: function () { tr.ask = f.q; doSearch(); render(); } })); });
      box.appendChild(faq);
    }
    return box;
  }
  function answerCard(r, open) {
    var chip = ASK_CHIP[r.kind] || ["", ""];
    var b = KB.bestPractice && KB.bestPractice[r.key];
    var details = h("div", { hidden: !open });
    if (r.steps.length) details.appendChild(h("ol", { class: "steps" }, r.steps.map(function (s) { return h("li", { text: s }); })));
    if (r.pitfalls) details.appendChild(h("div", { class: "det" }, h("b", { text: "Watch out: " }), r.pitfalls));
    if (b && b.yaml) details.appendChild(h("pre", { class: "out code", text: b.yaml }));
    var text = r.title + "\n" + r.answer + (r.steps.length ? "\n- " + r.steps.join("\n- ") : "") + (r.doc ? "\n" + r.doc : "");
    return h("div", { class: "card answer" },
      h("div", { class: "row" }, h("span", { class: "chip " + chip[1], text: chip[0] }), h("div", { class: "grow ttl", text: r.title })),
      r.answer ? h("div", { class: "say", text: r.answer }) : null,
      details,
      h("div", { class: "acts" },
        (r.steps.length || (b && b.yaml) || r.pitfalls) ? h("button", { class: "btn sm", text: open ? "Less" : "Steps", onclick: function (e) { details.hidden = !details.hidden; e.target.textContent = details.hidden ? "Steps" : "Less"; } }) : null,
        h("button", { class: "btn sm", text: "Copy", onclick: function () { copy(text, "Answer copied"); } }),
        h("button", { class: "btn sm", text: "Save to notes", onclick: function () { saveAsk(r.title, r.answer, "kb:" + r.key); } }),
        r.doc ? h("button", { class: "btn sm", text: "Docs", onclick: function () { openUrl(r.doc); } }) : null,
        r.guide ? h("button", { class: "btn sm", text: "Guide §" + r.guide.slice(1), onclick: function () { openGuide(r.guide); } }) : null));
  }
  function saveAsk(q, a, src) {
    var cl = call();
    cl.asks.push({ q: tr.ask || q, a: a, src: src, at: new Date().toISOString() });
    cl.notes.push({ id: C.uid("n"), kind: "note", text: "Q: " + (tr.ask || q) + " A: " + C.clip(a, 300), module: C.detectModule(q), owner: "", source: "ask", at: new Date().toISOString() });
    persist(); toast("Saved to this call's notes"); renderHeader();
  }
  function claudeCard() {
    var c = tr.claude;
    if (c.busy) return h("div", { class: "card" }, h("div", { class: "muted", text: "Asking Claude, searching developer.harness.io…" }));
    if (c.error) return h("div", { class: "card banner bad", text: c.error });
    return h("div", { class: "card answer" },
      h("div", { class: "row" }, h("span", { class: "chip info", text: "Claude" }), h("div", { class: "grow ttl", text: tr.ask })),
      h("div", { class: "say pre", text: c.text }),
      c.sources.length ? h("div", { class: "small" }, "Sources: ", c.sources.map(function (u, i) { return [i ? " · " : "", h("a", { href: "#", text: u.replace(/^https:\/\/developer\.harness\.io/, ""), onclick: function (e) { e.preventDefault(); openUrl(u); } })]; })) : null,
      h("div", { class: "acts" },
        h("button", { class: "btn sm", text: "Copy", onclick: function () { copy(c.text, "Answer copied"); } }),
        h("button", { class: "btn sm", text: "Save to notes", onclick: function () { saveAsk(tr.ask, c.text, "claude"); } })));
  }
  function askClaude() {
    var q = tr.ask.trim(); if (!q) return;
    tr.claude = { busy: true }; render();
    needOrigins(["https://api.anthropic.com/*"]).then(function (ok) {
      if (!ok) throw new Error("Permission to reach api.anthropic.com was not granted.");
      var c = cust();
      return A.askClaude(q, { summary: c ? c.name + " · modules " + (c.modules || []).join(", ") : "" }, { apiKey: gcfg().anthropicKey, model: gcfg().claudeModel || "claude-opus-5-5" });
    }).then(function (r) { tr.claude = { text: r.text || "(empty answer)", sources: r.sources || [] }; render(); },
      function (e) { tr.claude = { error: String((e && e.message) || e) }; render(); });
  }

  // --------------------------------------------------------------- discover
  function harnessTab() {
    return activeTab().then(function (t) {
      if (t && accountOf(t.url)) return t;
      return chrome.tabs.query({ url: "https://*.harness.io/*" }).then(function (all) {
        var c = cust(), want = c && c.harnessAccountId;
        all = (all || []).filter(function (x) { return accountOf(x.url); });
        return all.filter(function (x) { return want && accountOf(x.url) === want; })[0] || all[0] || null;
      }, function () { return null; });
    });
  }
  function runDiscover() {
    if (tr.disc && tr.disc.running) return;
    tr.disc = { running: true, step: "Finding your Harness tab", done: 0, total: 0 }; tab = "discover"; render();
    harnessTab().then(function (t) {
      if (!t) throw new Error("Open the customer's Harness account (app.harness.io/ng/account/…) in a tab, then press Discover.");
      var a = accountOf(t.url), c = cust();
      tr.disc.account = a; tr.disc.tabId = t.id;
      if (c && c.harnessAccountId && c.harnessAccountId !== a) tr.disc.mismatch = a;
      return chrome.scripting.executeScript({ target: { tabId: t.id }, world: "MAIN", func: function () { if (window.__haDiscover && window.__haDiscover.state !== "running") window.__haDiscover = null; } })
        .then(function () { return chrome.scripting.executeScript({ target: { tabId: t.id }, world: "MAIN", files: ["discover-reader.js"] }); })
        .then(function () { return poll(t.id); });
    }).then(function (inv) { finishDiscover(inv); }).catch(function (e) {
      var msg = String((e && e.message) || e);
      if (/Cannot access|host permission|not allowed/i.test(msg)) msg = "This extension can't read that tab. Use the popup's Grant access for custom Harness domains.";
      tr.disc = { error: msg }; render();
    });
  }
  function poll(tabId) {
    return new Promise(function (resolve, reject) {
      var started = Date.now();
      (function tick() {
        chrome.scripting.executeScript({ target: { tabId: tabId }, world: "MAIN", func: function () {
          var r = window.__haDiscover; if (!r) return null;
          return { state: r.state, step: r.step, done: r.done, total: r.total, error: r.error, inventory: r.state === "done" ? r.inventory : null };
        } }).then(function (res) {
          var r = res && res[0] && res[0].result;
          if (r && r.state === "done") return resolve(r.inventory);
          if (r && r.state === "error") return reject(new Error(r.error || "Discover failed in the Harness tab."));
          if (Date.now() - started > 180000) return reject(new Error("Discover took over 3 minutes. Try again on a quieter network."));
          if (r && tr.disc) { tr.disc.step = r.step; tr.disc.done = r.done; tr.disc.total = r.total; updateProgress(); }
          setTimeout(tick, 700);
        }, reject);
      })();
    });
  }
  function updateProgress() {
    var bar = $("disc-bar"), stp = $("disc-step");
    if (!bar || !tr.disc) return;
    bar.style.width = (tr.disc.total ? Math.min(100, Math.round(100 * tr.disc.done / tr.disc.total)) : 5) + "%";
    stp.textContent = tr.disc.step + (tr.disc.total ? " · " + tr.disc.done + "/" + tr.disc.total : "");
  }
  function finishDiscover(inv) {
    var plan = effectivePlan() || {};
    var pack = commitments(), cres = null;
    if (pack && window.HACommit && HACommit.engine) { try { cres = HACommit.engine.evaluate(pack, inv); } catch (e) { cres = null; } }
    var res = D.compare(inv, plan, { now: new Date(), pack: pack, commitmentResults: cres });
    var prev = lastDiscover();
    var snap = { at: new Date().toISOString(), account: inv.account, host: inv.host, rows: res.rows, summary: res.summary, cisScore: res.cisScore, errors: res.errors, truncated: !!inv.truncated,
      counts: { orgs: (inv.orgs || []).length, projects: (inv.projects || []).length, pipelines: (inv.pipelines || []).length, connectors: (inv.connectors || []).length, delegates: (inv.delegates || []).length } };
    snap.changes = prev ? D.diff(prev.rows, res.rows) : [];
    var mismatch = tr.disc && tr.disc.mismatch;
    tr.disc = { mismatch: mismatch };
    st.discover[key] = [snap].concat(st.discover[key] || []).slice(0, 10);
    S.saveDiscover(key, snap).then(function () {
      var c = cust();
      if (c && !c.harnessAccountId && inv.account) { c.harnessAccountId = inv.account; S.saveCustomer(c, key); }
    });
    render();
    toast("Discover done: " + res.summary.no + " no, " + res.summary.overdue + " overdue");
  }

  var ST_CHIP = { yes: "green", no: "red", partial: "warn", unknown: "", overdue: "red" };
  function renderDiscover() {
    var box = h("div"), snap = lastDiscover(), d = tr.disc || {};
    var head = h("div", { class: "card" },
      h("div", { class: "row" },
        h("div", { class: "grow" }, h("h2", { text: "Discover" }),
          h("div", { class: "muted small", text: "Reads the Harness account in your tab (read-only, your login) and checks it against the intake answers, package, Kantata milestones, commitments and the CIS benchmark." })),
        h("button", { class: "btn pri", disabled: !!d.running, text: d.running ? "Reading…" : snap ? "Run again" : "Discover", onclick: runDiscover })));
    if (d.running) head.appendChild(h("div", { class: "prog" }, h("div", { class: "bar", id: "disc-bar", style: "width:5%" }), h("div", { class: "small muted", id: "disc-step", text: d.step })));
    if (d.error) head.appendChild(h("div", { class: "banner bad", style: "margin:8px 0 0", text: d.error }));
    if (d.mismatch) head.appendChild(h("div", { class: "banner warn", style: "margin:8px 0 0", text: "The tab is on account " + d.mismatch + ", not " + cust().harnessAccountId + ". Results were saved under " + cust().name + "; switch customer if that's wrong." }));
    box.appendChild(head);
    if (!snap) {
      box.appendChild(h("div", { class: "card empty", text: "No run yet. Open the customer's Harness account and press Discover. It takes 10–60 seconds." }));
      return box;
    }
    var sm = snap.summary;
    var score = snap.cisScore;
    box.appendChild(h("div", { class: "card" },
      h("div", { class: "row" },
        score != null ? h("div", { class: "ring " + (score >= 80 ? "good" : score >= 50 ? "warn" : "bad"), title: "CIS benchmark score, weighted by level" }, h("b", { text: String(score) }), h("span", { text: "CIS" })) : null,
        h("div", { class: "grow" },
          h("div", { class: "row tally" },
            tally("no", sm.no + sm.overdue, "need work"), tally("partial", sm.partial, "partly"), tally("yes", sm.yes, "done"), tally("unknown", sm.unknown, "can't tell")),
          h("div", { class: "muted small", text: snap.account + " · " + ago(snap.at) + " · " + snap.counts.projects + " projects, " + snap.counts.pipelines + " pipelines, " + snap.counts.connectors + " connectors, " + snap.counts.delegates + " delegates" + (snap.truncated ? " · large account, partly read" : "") }))),
      snap.changes && snap.changes.length ? h("div", { class: "small", style: "margin-top:8px" }, h("b", { text: "Since last run: " }),
        snap.changes.slice(0, 5).map(function (x, i) { return [i ? " · " : "", x.title + " " + (x.from ? D.LABEL[x.from] + " → " : "new: ") + D.LABEL[x.to]]; })) : null,
      h("div", { class: "row", style: "margin-top:10px" },
        h("div", { class: "seg" },
          h("button", { text: "Gaps", "aria-pressed": String(tr.discFilter === "gaps"), onclick: function () { tr.discFilter = "gaps"; render(); } }),
          h("button", { text: "All", "aria-pressed": String(tr.discFilter === "all"), onclick: function () { tr.discFilter = "all"; render(); } })),
        h("button", { class: "btn sm pri", text: "Add gaps to agenda", onclick: function () { addGaps(D.toAgenda(snap.rows)); } }),
        h("button", { class: "btn sm", text: "Copy report", onclick: function () { copy(D.toMarkdown(snap, { customer: cust().name, account: snap.account, at: snap.at }), "Report copied"); } }),
        h("button", { class: "btn sm", text: ".md", onclick: function () { download("discover-" + snap.account + "-" + snap.at.slice(0, 10) + ".md", D.toMarkdown(snap, { customer: cust().name, account: snap.account, at: snap.at })); } }))));
    var rows = snap.rows.filter(function (r) { return tr.discFilter === "all" || r.status !== "yes"; });
    D.AREAS.forEach(function (area) {
      var rs = rows.filter(function (r) { return r.area === area; });
      if (!rs.length) return;
      var card = h("div", { class: "card" }, h("h3", { style: "margin-top:0", text: area + " (" + rs.length + ")" }));
      rs.forEach(function (r) { card.appendChild(discRow(r)); });
      box.appendChild(card);
    });
    if (!rows.length) box.appendChild(h("div", { class: "card empty", text: "No gaps. Everything checked matches." }));
    var errs = Object.keys(snap.errors || {});
    if (errs.length) box.appendChild(h("div", { class: "card small muted", text: "Not readable with this login: " + errs.join(", ") + ". Those rows show as Can't tell." }));
    return box;
  }
  function tally(stt, n, label) { return h("span", { class: "tal " + ST_CHIP[stt] }, h("b", { text: String(n) }), " " + label); }
  function discRow(r) {
    var open = !!tr.discOpen[r.id];
    var b = r.kb && KB.bestPractice && KB.bestPractice[r.kb];
    var more = h("div", { class: "more", hidden: !open },
      r.expected ? h("div", { class: "det" }, h("b", { text: "Expected: " }), r.expected) : null,
      r.found ? h("div", { class: "det" }, h("b", { text: "Found: " }), r.found) : null,
      r.detail ? h("div", { class: "det", text: r.detail }) : null,
      r.fix && r.status !== "yes" ? h("div", { class: "det fix" }, h("b", { text: "Fix: " }), r.fix) : null,
      b ? h("div", { class: "kb" }, h("div", { class: "det" }, h("b", { text: "Best practice: " }), String(b.summary || "").replace(/<[^>]+>/g, "")), b.how ? h("div", { class: "det", text: String(b.how).replace(/<[^>]+>/g, "") }) : null, b.yaml ? h("pre", { class: "out code", text: b.yaml }) : null) : null);
    return h("div", { class: "item drow" },
      h("span", { class: "chip st " + ST_CHIP[r.status], text: D.LABEL[r.status] }),
      h("div", { class: "body" },
        h("button", { class: "ttl linkish", text: r.title, "aria-expanded": String(open), onclick: function () { tr.discOpen[r.id] = !open; render(); } }),
        h("div", { class: "det", text: r.found + (r.due ? " · " + r.due : "") }),
        more,
        h("div", { class: "acts" },
          r.status !== "yes" ? h("button", { class: "btn sm", text: "+ Agenda", onclick: function () { addGaps([{ title: (r.status === "overdue" ? "Overdue: " : "") + r.title, why: r.found, kb: r.kb }]); } }) : null,
          r.guide ? h("button", { class: "btn sm", text: "Guide §" + r.guide.slice(1), onclick: function () { openGuide(r.guide); } }) : null,
          r.kb && !b ? h("button", { class: "btn sm", text: "KB", onclick: function () { tr.ask = r.title; doSearch(); tab = "ask"; render(); } }) : null)));
  }
  function addGaps(gaps) {
    var cl = call(), have = {}, n = 0;
    cl.agenda.forEach(function (a) { have[a.title.toLowerCase()] = 1; });
    gaps.forEach(function (g) {
      if (have[g.title.toLowerCase()]) return;
      cl.agenda.push({ id: C.uid("g"), kind: "drift", priority: 6, title: g.title, detail: g.why || "", module: C.detectModule(g.title), estMin: 5, status: "open", kb: g.kb || "" });
      n++;
    });
    persist(); render(); toast(n ? "Added " + n + " to call " + cl.n + "'s agenda" : "Already on the agenda");
  }

  // ------------------------------------------------------------------ calls
  function renderCalls() {
    var box = h("div"), list = calls(), cl = call();
    box.appendChild(h("div", { class: "card" }, h("div", { class: "row" },
      h("div", { class: "grow" }, h("h2", { text: "Calls with " + cust().name }),
        h("div", { class: "muted small", text: list.length + " calls · " + C.fmtDur(list.reduce(function (n, c) { return n + (c.minutes || 0); }, 0)) + " logged" + engagementLine() })),
      h("button", { class: "btn pri", text: "New call", onclick: newCallFlow }))));
    var card = h("div", { class: "card" });
    if (!list.length) card.appendChild(h("div", { class: "empty", text: "No calls yet." }));
    list.forEach(function (c) {
      var isCur = cl && c.id === cl.id, open = tr.openCall === c.id;
      var stChip = { planned: ["Planned", ""], live: ["Live", "red"], paused: ["Paused", "warn"], ended: ["Ended, not wrapped", "warn"], finished: ["Finished", "green"] }[c.status] || [c.status, ""];
      var row = h("div", { class: "item" + (isCur ? " cur" : "") },
        h("div", { class: "num", text: String(c.n) }),
        h("div", { class: "body" },
          h("div", { class: "row" }, h("b", { text: C.fmtDate(c.date) }), h("span", { class: "chip " + stChip[1], text: stChip[0] }), c.minutes ? h("span", { class: "muted small", text: C.fmtDur(c.minutes) }) : null,
            c.kantata && c.kantata.timeEntryId ? h("span", { class: "chip info", text: "Kantata ✓" }) : null, c.slack && c.slack.postedAt ? h("span", { class: "chip info", text: "Slack ✓" }) : null),
          c.tldr ? h("div", { class: "det", text: C.clip(c.tldr, 160) }) : h("div", { class: "det muted", text: c.agenda.filter(function (a) { return a.status === "covered"; }).length + "/" + c.agenda.length + " agenda covered · " + c.notes.length + " notes" }),
          open ? h("pre", { class: "out", text: C.buildMoM(c, ctx()) }) : null,
          h("div", { class: "acts" },
            !isCur && c.status !== "finished" ? h("button", { class: "btn sm pri", text: "Make current", onclick: function () { st.current[key] = c.id; persist(true); tab = "agenda"; render(); } }) : null,
            isCur ? h("span", { class: "chip info", text: "Current" }) : null,
            h("button", { class: "btn sm", text: open ? "Hide minutes" : "Minutes", onclick: function () { tr.openCall = open ? "" : c.id; render(); } }),
            h("button", { class: "btn sm", text: "Copy", onclick: function () { copy(C.buildMoM(c, ctx()), "Minutes copied"); } }),
            h("button", { class: "btn sm danger", text: "Delete", onclick: function () {
              confirmBox("Delete call " + c.n + "?", "Removes it from this browser. Anything already sent to Kantata or Slack stays there.", "Delete", function () {
                st.calls[key] = calls().filter(function (x) { return x.id !== c.id; });
                if (st.current[key] === c.id) delete st.current[key];
                S.deleteCall(key, c.id).then(render);
              }, true);
            } }))));
      card.appendChild(row);
    });
    box.appendChild(card);
    return box;
  }
  function engagementLine() {
    var c = cust(); if (!c || !c.endDate) return "";
    var days = Math.round((Date.parse(c.endDate + "T12:00:00") - Date.now()) / 86400000);
    return " · " + (days >= 0 ? days + " days left" : "ended " + -days + " days ago");
  }
  function newCallFlow() {
    var cl = call();
    var go = function () { S.putCall(st, key, makeCall()); persist(true); tab = "agenda"; render(); toast("Call " + call().n + " ready"); };
    if (cl && cl.status !== "planned") {
      confirmBox("Start a new call?", "Call " + cl.n + " is " + cl.status + " and not wrapped up. It stays in Calls; you can make it current again.", "New call", go);
    } else if (cl && cl.status === "planned") { toast("Call " + cl.n + " is already ready on Agenda"); tab = "agenda"; render(); }
    else go();
  }

  // ---------------------------------------------------------------- wrap-up
  function entry() {
    var cl = call(), e = C.buildTimeEntry(cl, ctx());
    if (cl.timeDesc && cl.timeDesc.trim()) {
      e.description = cl.timeDesc.trim();
      e.text = (e.milestone ? e.milestone + " | " : "") + e.hours + "h | " + e.date + " | " + e.description;
    }
    return e;
  }
  function ensureNextAgenda() {
    var cl = call();
    if (cl.nextAgenda == null) cl.nextAgenda = cl.agenda.filter(function (a) { return a.status !== "covered"; }).map(function (a) { return a.title; }).slice(0, 6);
  }
  function milestones() { return ((effectivePlan() || {}).milestones || []); }
  function curMilestone() { var cl = call(); return milestones().filter(function (m) { return m.id === cl.milestoneId; })[0] || null; }
  function kantataReady() { var c = cust(); return !!(gcfg().kantataToken && c && c.kantataWorkspaceId); }

  function renderWrap() {
    var cl = call(), box = h("div");
    ensureNextAgenda();
    if (!cl.milestoneId) { var g = C.guessMilestone(cl, effectivePlan()); if (g) { cl.milestoneId = g; persist(); } }
    if (cl.status === "live" || cl.status === "paused") box.appendChild(h("div", { class: "banner warn" }, "Call " + cl.n + " is still " + cl.status + ". ", h("button", { class: "btn sm", text: "End it", onclick: endCall })));

    var gapsBox = h("div", { class: "card" });
    var refresh = function () { fillGaps(gapsBox); };
    box.appendChild(gapsBox);

    // 1. What we covered and what we didn't, and why
    var cov = cl.agenda.filter(function (a) { return a.status === "covered"; }), notCov = cl.agenda.filter(function (a) { return a.status !== "covered"; });
    var reasonsCard = h("div", { class: "card" }, h("h2", { text: "1 · Planned but not covered" }),
      h("div", { class: "muted small", text: cov.length + " covered" + (cov.length ? ": " + cov.map(function (a) { return a.title; }).slice(0, 3).join("; ") + (cov.length > 3 ? "…" : "") : "") }));
    if (!notCov.length) reasonsCard.appendChild(h("div", { class: "empty", text: "Everything planned was covered." }));
    notCov.forEach(function (a) {
      var cur = (cl.reasons || {})[a.id] || "";
      var preset = C.REASONS.indexOf(cur) >= 0;
      var sel = h("select", { "aria-label": "Why not covered" }, h("option", { value: "", text: "Why not?" }));
      C.REASONS.forEach(function (r) { sel.appendChild(h("option", { value: r, text: r, selected: r === cur })); });
      sel.appendChild(h("option", { value: "__other", text: "Other…", selected: !!cur && !preset }));
      var other = h("input", { type: "text", placeholder: "Reason", value: preset ? "" : cur, hidden: !(cur && !preset) });
      var setR = function (v) { cl.reasons = cl.reasons || {}; if (v) cl.reasons[a.id] = v; else delete cl.reasons[a.id]; persist(); refresh(); };
      sel.addEventListener("change", function () { if (sel.value === "__other") { other.hidden = false; other.focus(); } else { other.hidden = true; setR(sel.value); } });
      other.addEventListener("input", function () { setR(other.value.trim()); });
      reasonsCard.appendChild(h("div", { class: "item" }, h("div", { class: "body" },
        h("div", { class: "row" }, h("div", { class: "grow ttl", text: a.title }), a.status === "open" ? h("button", { class: "btn sm", text: "Actually covered", onclick: function () { a.status = "covered"; persist(); render(); } }) : null),
        h("div", { class: "row", style: "margin-top:4px" }, h("div", { class: "grow" }, sel), h("div", { class: "grow" }, other)))));
    });
    box.appendChild(reasonsCard);

    // 2. Follow-up
    cl.followUp = cl.followUp || { date: "", text: "" };
    var fuDate = h("input", { type: "date", value: cl.followUp.date || "" });
    var fuText = h("input", { type: "text", placeholder: "e.g. Walk through the prod approval policy with Sam", value: cl.followUp.text || "" });
    fuDate.addEventListener("input", function () { cl.followUp.date = fuDate.value; persist(); refresh(); });
    fuText.addEventListener("input", function () { cl.followUp.text = fuText.value; persist(); });
    var quick = function (days, label) { return h("button", { class: "btn sm", text: label, onclick: function () { var d = new Date(Date.now() + days * 86400000); while (d.getDay() === 0 || d.getDay() === 6) d = new Date(d.getTime() + 86400000); cl.followUp.date = C.ymd(d); persist(); render(); } }); };
    box.appendChild(h("div", { class: "card" }, h("h2", { text: "2 · Follow-up" }),
      h("div", { class: "row" }, quick(2, "+2 days"), quick(7, "+1 week"), quick(14, "+2 weeks")),
      h("div", { class: "row", style: "margin-top:6px" }, h("div", { style: "width:150px" }, fuDate), h("div", { class: "grow" }, fuText)),
      h("div", { class: "row", style: "margin-top:8px" },
        h("button", { class: "btn sm", disabled: !cl.followUp.date, text: "Calendar invite (.ics)", onclick: function () { download("follow-up-" + cl.followUp.date + ".ics", C.buildFollowUpICS(cl, ctx()), "text/calendar"); } }),
        h("button", { class: "btn sm", text: "Copy follow-up email", onclick: function () { copy(C.buildFollowUpEmail(cl, ctx()), "Email copied"); } }))));

    // 3. Summary
    var tl = h("textarea", { placeholder: "2-3 sentences for the channel and Kantata", value: cl.tldr || "" });
    tl.addEventListener("input", function () { cl.tldr = tl.value; persist(); refresh(); });
    var na = h("textarea", { placeholder: "One per line. Prefilled from what wasn't covered.", value: (cl.nextAgenda || []).join("\n") });
    na.addEventListener("input", function () { cl.nextAgenda = na.value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean); persist(); });
    box.appendChild(h("div", { class: "card" }, h("h2", { text: "3 · Summary" }),
      field("TL;DR", tl), h("div", { class: "row", style: "margin-top:6px" }, h("button", { class: "btn sm", text: "Draft it for me", onclick: function () { var t = C.autoTldr(cl, ctx()); if (!t) return toast("Add notes first"); cl.tldr = t; tl.value = t; persist(); refresh(); } })),
      field("Next call agenda", na)));

    // 4. Kantata
    box.appendChild(kantataCard(refresh));

    // 5. Slack
    box.appendChild(slackCard());

    // 6. Do it all
    box.appendChild(h("div", { class: "card doall" }, h("div", { class: "row" },
      h("div", { class: "grow" }, h("b", { text: "Send it all and finish" }), h("div", { class: "muted small", text: "Shows everything first. Logs time, posts the update and moves the milestone in Kantata, posts to Slack, then saves the call." })),
      h("button", { class: "btn pri", text: "Review & send…", onclick: doItAll }))));
    refresh();
    return box;
  }
  function fillGaps(el) {
    el.textContent = "";
    var gaps = C.missingUpdates(call(), ctx());
    el.appendChild(h("h2", { text: gaps.length ? "Still missing (" + gaps.length + ")" : "Nothing missing" }));
    if (!gaps.length) { el.appendChild(h("div", { class: "muted small", text: "Agenda, reasons, follow-up, notes, milestone and duration are all in." })); return; }
    el.appendChild(h("ul", { class: "gaps" }, gaps.map(function (g) { return h("li", { text: g }); })));
  }

  function kantataCard(refresh) {
    var cl = call(), c = cust();
    var date = h("input", { type: "date", value: cl.date });
    date.addEventListener("input", function () { cl.date = date.value; persist(); refresh(); });
    var mins = h("input", { type: "number", min: "0", step: "5", value: cl.minutes || "" });
    var hrs = h("span", { class: "chip info", text: C.roundHours(cl.minutes) + "h" });
    mins.addEventListener("input", function () { cl.minutes = Math.max(0, parseInt(mins.value, 10) || 0); cl.minutesSource = "manual"; hrs.textContent = C.roundHours(cl.minutes) + "h"; persist(); refresh(); });
    var ms = h("select", { "aria-label": "Milestone" }, h("option", { value: "", text: milestones().length ? "Choose the milestone" : "No milestones yet (Setup → Kantata)" }));
    milestones().forEach(function (m) { ms.appendChild(h("option", { value: m.id, text: m.title + (m.percentComplete != null ? " · " + m.percentComplete + "%" : "") + (m.dueDate ? " · due " + m.dueDate : ""), selected: m.id === cl.milestoneId })); });
    ms.addEventListener("change", function () { cl.milestoneId = ms.value; cl.milestoneUpdate = { percent: null, state: "" }; persist(); render(); });
    var desc = h("textarea", { placeholder: "Leave empty to use the generated description", value: cl.timeDesc || "" });
    desc.addEventListener("input", function () { cl.timeDesc = desc.value; persist(); });
    var m = curMilestone();
    cl.milestoneUpdate = cl.milestoneUpdate || { percent: null, state: "" };
    var pct = h("input", { type: "number", min: "0", max: "100", step: "5", value: cl.milestoneUpdate.percent != null ? cl.milestoneUpdate.percent : (m && m.percentComplete != null ? m.percentComplete : "") });
    pct.addEventListener("input", function () { var v = parseInt(pct.value, 10); cl.milestoneUpdate.percent = isFinite(v) ? Math.max(0, Math.min(100, v)) : null; persist(); });
    var stSel = h("select", {}, [["", "Keep state"], ["not started", "Not started"], ["started", "In progress"], ["completed", "Completed"]].map(function (o) { return h("option", { value: o[0], text: o[1], selected: cl.milestoneUpdate.state === o[0] }); }));
    stSel.addEventListener("change", function () { cl.milestoneUpdate.state = stSel.value; if (stSel.value === "completed") { cl.milestoneUpdate.percent = 100; pct.value = 100; } persist(); });
    var k = cl.kantata || {};
    var ready = kantataReady();
    return h("div", { class: "card" }, h("h2", { text: "4 · Kantata" }),
      calendarImport(function () { persist(true); render(); }),
      h("div", { class: "row" },
        h("div", { class: "grow" }, field("Date", date)),
        h("div", { class: "grow" }, field("Minutes", mins)),
        h("div", {}, h("label", { class: "f", text: "Bill" }), hrs)),
      field("Milestone", ms),
      m ? h("div", { class: "row" },
        h("div", { style: "width:110px" }, field("Milestone %", pct)),
        h("div", { class: "grow" }, field("Milestone state", stSel)),
        m.hoursBudget ? h("div", { class: "small muted", style: "margin-top:20px", text: (m.hoursLogged || 0) + " of " + m.hoursBudget + "h used" }) : null) : null,
      field("Time entry notes", desc),
      h("pre", { class: "out", style: "margin-top:8px", text: entry().text }),
      h("div", { class: "row", style: "margin-top:8px" },
        h("button", { class: "btn", text: "Copy entry", onclick: function () { copy(entry().text, "Time entry copied"); } }),
        h("button", { class: "btn", text: "Copy update post", onclick: function () { copy(C.buildKantataPost(cl, ctx()), "Update copied"); } }),
        c.kantataUrl ? h("button", { class: "btn", text: "Open Kantata", onclick: function () { openUrl(c.kantataUrl); } }) : null),
      !ready ? h("div", { class: "hint", text: "To log straight into Kantata, add your Kantata token (Setup → Your settings) and the customer's workspace." }) : null,
      k.timeEntryId ? h("div", { class: "small good-t", text: "Time logged in Kantata (entry " + k.timeEntryId + ")" + (k.postId ? ", update posted" : "") + (k.storyUpdatedAt ? ", milestone updated" : "") + "." }) : null);
  }
  function calendarImport(done) {
    var cl = call();
    var ta = h("input", { type: "text", placeholder: "Paste the event time, e.g. 2:00 – 3:30pm" });
    var file = h("input", { type: "file", accept: ".ics,text/calendar", hidden: true });
    var apply = function (text) {
      var evs = C.parseICS(text);
      if (evs.length) {
        var ev = C.pickEvent(evs, new Date());
        cl.date = C.ymd(new Date(ev.start)); cl.minutes = ev.durationMin; cl.minutesSource = "calendar"; cl.eventTitle = ev.summary;
        cl.attendees = ev.attendees.slice(0, 12);
        return done();
      }
      var mm = C.parseTimeRange(text);
      if (mm) { cl.minutes = mm; cl.minutesSource = "calendar"; return done(); }
      toast("No event or time range found");
    };
    file.addEventListener("change", function () { var f = file.files[0]; if (f) f.text().then(apply); });
    return h("div", { style: "margin-bottom:4px" },
      cl.eventTitle ? h("div", { class: "small" }, "From calendar: ", h("b", { text: cl.eventTitle })) : null,
      h("div", { class: "row" }, h("button", { class: "btn sm", text: "Import .ics", onclick: function () { file.click(); } }), file,
        h("div", { class: "grow" }, ta), h("button", { class: "btn sm", text: "Use", onclick: function () { apply(ta.value); } })),
      cl.segments.length > 1 ? h("div", { class: "hint", text: "Timer: " + cl.segments.length + " segments (paused " + (cl.segments.length - 1) + "×), " + C.fmtDur(C.segmentMinutes(cl.segments)) + " in total." }) : null);
  }
  function slackCard() {
    var cl = call(), c = cust();
    var sl = C.buildSlack(cl, ctx()), mom = C.buildMoM(cl, ctx());
    var showSlack = tr.wrapView === "slack";
    var hook = (c.slackWebhook || gcfg().slackWebhook || "").trim();
    return h("div", { class: "card" },
      h("div", { class: "row" }, h("h2", { class: "grow", text: "5 · Slack & minutes" }),
        h("div", { class: "seg" },
          h("button", { text: "Slack", "aria-pressed": String(showSlack), onclick: function () { tr.wrapView = "slack"; render(); } }),
          h("button", { text: "Minutes", "aria-pressed": String(!showSlack), onclick: function () { tr.wrapView = "md"; render(); } }))),
      h("pre", { class: "out", text: showSlack ? sl.text : mom }),
      h("div", { class: "row", style: "margin-top:8px" },
        h("button", { class: "btn", text: "Copy Slack", onclick: function () { copy(sl.text, "Slack text copied"); } }),
        h("button", { class: "btn", text: "Copy minutes", onclick: function () { copy(mom, "Minutes copied"); } }),
        h("button", { class: "btn", text: ".md", onclick: function () { download("call-" + cl.n + "-" + (cl.date || "") + ".md", mom); } }),
        h("button", { class: "btn pri", disabled: !hook, text: cl.slack && cl.slack.postedAt ? "Post again…" : "Post to Slack…", onclick: function () { runActions(["slack"]); } }),
        c.slackChannelUrl ? h("button", { class: "btn", text: "Open channel", onclick: function () { openUrl(c.slackChannelUrl); } }) : null),
      !hook ? h("div", { class: "hint", text: "Add the channel's Slack webhook in Setup to post with one click. Until then, Copy Slack and paste." }) : null,
      cl.slack && cl.slack.postedAt ? h("div", { class: "small good-t", text: "Posted " + new Date(cl.slack.postedAt).toLocaleString() }) : null);
  }

  // ---- Sending: Kantata + Slack, always behind one confirm with a per-action status ----
  var KAPI = "https://api.mavenlink.com/api/v1";
  function kantata(method, path, body) {
    return fetch(KAPI + path, {
      method: method,
      headers: { "Authorization": "Bearer " + gcfg().kantataToken, "Content-Type": "application/json", "Accept": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) {}
        if (!r.ok) {
          var msg = j && (j.errors ? j.errors.map(function (e) { return e.message || e; }).join("; ") : j.error) || t.slice(0, 160);
          throw new Error("Kantata " + r.status + (r.status === 401 ? " (token rejected)" : "") + ": " + msg);
        }
        return j || {};
      });
    });
  }
  function firstId(j, k) { var r = (j.results || [])[0]; return r ? String(r.id) : (j[k] ? Object.keys(j[k])[0] : ""); }
  function storyId() { var cl = call(); return /^k\d+$/.test(cl.milestoneId || "") ? cl.milestoneId.slice(1) : ""; }

  function actionList(ids) {
    var cl = call(), c = cust(), e = entry(), m = curMilestone(), mu = cl.milestoneUpdate || {};
    var hook = (c.slackWebhook || gcfg().slackWebhook || "").trim();
    var all = [
      { id: "time", label: "Log " + e.hours + "h in Kantata" + (m ? " on " + m.title : ""), on: kantataReady() && cl.minutes > 0, why: !kantataReady() ? "needs Kantata token and workspace" : !cl.minutes ? "no minutes" : "", done: cl.kantata && cl.kantata.timeEntryId,
        preview: e.date + " · " + e.hours + "h · billable\n" + e.description,
        run: function () {
          return kantata("POST", "/time_entries.json", { time_entries: [Object.assign({ workspace_id: c.kantataWorkspaceId, date_performed: e.date, time_in_minutes: cl.minutes, notes: e.description, billable: true }, storyId() ? { story_id: storyId() } : {})] })
            .then(function (j) { cl.kantata = Object.assign({}, cl.kantata, { timeEntryId: firstId(j, "time_entries"), loggedAt: new Date().toISOString() }); });
        } },
      { id: "post", label: "Post the call update to the Kantata project", on: kantataReady(), why: kantataReady() ? "" : "needs Kantata token and workspace", done: cl.kantata && cl.kantata.postId,
        preview: C.buildKantataPost(cl, ctx()),
        run: function () {
          return kantata("POST", "/posts.json", { posts: [Object.assign({ workspace_id: c.kantataWorkspaceId, message: C.buildKantataPost(cl, ctx()) }, storyId() ? { story_id: storyId() } : {})] })
            .then(function (j) { cl.kantata = Object.assign({}, cl.kantata, { postId: firstId(j, "posts") }); });
        } },
      { id: "story", label: m ? "Move milestone \"" + m.title + "\"" + (mu.percent != null ? " to " + mu.percent + "%" : "") + (mu.state ? " · " + mu.state : "") : "Update the milestone",
        on: kantataReady() && !!storyId() && (mu.percent != null || !!mu.state), why: !storyId() ? "choose a Kantata milestone" : (mu.percent == null && !mu.state) ? "set % or state" : !kantataReady() ? "needs Kantata token" : "",
        preview: m ? m.title + ": " + (m.percentComplete != null ? m.percentComplete + "%" : "?") + " → " + (mu.percent != null ? mu.percent + "%" : "same") + (mu.state ? ", " + mu.state : "") : "",
        run: function () {
          var body = {}; if (mu.percent != null) body.percentage_complete = mu.percent; if (mu.state) body.state = mu.state;
          return kantata("PUT", "/stories/" + storyId() + ".json", { story: body }).then(function () {
            cl.kantata = Object.assign({}, cl.kantata, { storyUpdatedAt: new Date().toISOString() });
            var cm = (c.milestones || []).filter(function (x) { return x.id === cl.milestoneId; })[0];
            if (cm) { if (mu.percent != null) cm.percentComplete = mu.percent; if (mu.state) cm.status = { completed: "completed", started: "in_progress", "not started": "not_started" }[mu.state]; S.setMilestones(key, c.milestones); }
          });
        } },
      { id: "slack", label: "Post to Slack", on: /^https:\/\/hooks\.slack\.com\/(services|workflows)\//.test(hook), why: hook ? "webhook URL looks wrong" : "no webhook in Setup", done: cl.slack && cl.slack.postedAt,
        preview: C.buildSlack(cl, ctx()).text,
        run: function () {
          var sl = C.buildSlack(cl, ctx());
          return fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sl.payload) }).then(function (r) {
            return r.text().then(function (t) { if (!r.ok) throw new Error("Slack " + r.status + ": " + t.slice(0, 120)); cl.slack = { postedAt: new Date().toISOString() }; });
          });
        } },
      { id: "finish", label: "Save call " + cl.n + " and set up call " + (cl.n + 1), on: true, why: "", preview: "", run: function () { return finishCall(); } }
    ];
    return all.filter(function (a) { return !ids || ids.indexOf(a.id) >= 0; });
  }
  function doItAll() { runActions(null); }
  function runActions(ids) {
    var acts = actionList(ids);
    var pick = {};
    acts.forEach(function (a) { pick[a.id] = a.on && !a.done; });
    if (ids && ids.length === 1) pick[ids[0]] = acts[0].on;
    var rows = h("div");
    var draw = function (status) {
      rows.textContent = "";
      acts.forEach(function (a) {
        var s = status && status[a.id];
        var cb = h("input", { type: "checkbox", checked: pick[a.id], disabled: !a.on || !!status, "aria-label": a.label });
        cb.addEventListener("change", function () { pick[a.id] = cb.checked; });
        var pv = a.preview ? h("pre", { class: "out", hidden: true, text: a.preview }) : null;
        rows.appendChild(h("div", { class: "act" },
          h("div", { class: "row" }, cb,
            h("div", { class: "grow" }, h("b", { text: a.label }), a.done && !s ? h("span", { class: "chip green", style: "margin-left:6px", text: "done before" }) : null, !a.on ? h("div", { class: "muted small", text: "Skipped: " + a.why }) : null),
            pv ? h("button", { class: "btn sm", text: "Preview", onclick: function () { pv.hidden = !pv.hidden; } }) : null,
            s ? h("span", { class: "chip " + (s.ok ? "green" : s.ok === false ? "red" : "info"), text: s.ok ? "Done" : s.ok === false ? "Failed" : s.skip ? "Skipped" : "…" }) : null),
          s && s.error ? h("div", { class: "small bad-t", text: s.error }) : null, pv));
      });
    };
    draw(null);
    var goBtn = h("button", { class: "btn pri", text: "Send" });
    var cancel = h("button", { class: "btn", text: "Cancel" });
    var close = modal([h("h2", { text: ids && ids.length === 1 ? "Send this?" : "Send it all?" }),
      h("div", { class: "muted small", text: "Nothing is sent until you press Send. Kantata uses your token; Slack posts to the customer channel's webhook." }), rows,
      h("div", { class: "row", style: "margin-top:12px" }, cancel, goBtn)]);
    cancel.onclick = function () { close(); render(); };
    goBtn.onclick = function () {
      var chosen = acts.filter(function (a) { return pick[a.id]; });
      if (!chosen.length) return toast("Nothing selected");
      var origins = [];
      if (chosen.some(function (a) { return a.id === "time" || a.id === "post" || a.id === "story"; })) origins.push("https://api.mavenlink.com/*");
      if (chosen.some(function (a) { return a.id === "slack"; })) origins.push("https://hooks.slack.com/*");
      goBtn.disabled = true; cancel.disabled = true;
      var status = {};
      acts.forEach(function (a) { status[a.id] = pick[a.id] ? {} : { skip: true }; });
      draw(status);
      needOrigins(origins).then(function (ok) {
        if (!ok) throw new Error("Permission to reach " + origins.join(" and ") + " was not granted.");
        var failed = false;
        return chosen.reduce(function (p, a) {
          return p.then(function () {
            if (a.id === "finish" && failed) { status[a.id] = { ok: false, error: "Not saved because something above failed. Fix it and send again; done items are skipped." }; return draw(status); }
            return Promise.resolve().then(a.run).then(function () { status[a.id] = { ok: true }; saveCurrent(); return persist(true); },
              function (e) { failed = true; status[a.id] = { ok: false, error: String((e && e.message) || e) }; }).then(function () { draw(status); });
          });
        }, Promise.resolve()).then(function () { return failed; });
      }).then(function (failed) {
        cancel.disabled = false; cancel.textContent = "Close"; goBtn.hidden = true;
        if (failed) return;
        var sent = chosen.filter(function (a) { return a.id !== "finish"; }).length, left = acts.length - chosen.length;
        toast(sent ? "Sent " + sent + (left ? " · " + left + " skipped" : "") : "Call saved" + (left ? " · nothing sent" : ""));
      }, function (e) {
        cancel.disabled = false; cancel.textContent = "Close"; goBtn.hidden = true;
        rows.appendChild(h("div", { class: "banner bad", style: "margin-top:8px", text: String((e && e.message) || e) }));
      });
    };
  }
  function finishCall() {
    var cl = call();
    if (cl.status === "live" || cl.status === "paused") { closeSeg(cl); if (!cl.minutesSource || cl.minutesSource === "timer") { cl.minutes = Math.max(1, Math.round(liveMinutes(cl))); cl.minutesSource = "timer"; } }
    cl.final = C.finalizeCall(cl, ctx());
    cl.status = "finished"; cl.finishedAt = cl.final.finishedAt;
    S.putCall(st, key, cl);
    S.putCall(st, key, makeCall());
    return persist(true).then(function () { tab = "calls"; tr.openCall = ""; });
  }

  // ------------------------------------------------------------------ setup
  function renderSetup() {
    var box = h("div");
    var ab = accountBanner(); if (ab && tr.editing !== "new") box.appendChild(ab);
    if (tr.editing || !Object.keys(st.customers).length) box.appendChild(customerForm(tr.editing === "new" || !cust() ? null : key));
    else box.appendChild(customerSummary());
    box.appendChild(importCard());
    box.appendChild(globalCard());
    box.appendChild(h("div", { class: "card" }, h("h2", { text: "Where your data lives" }),
      h("div", { class: "small muted", text: "Everything is stored in this browser profile (chrome.storage.local): customers, every call, Discover snapshots, keys. Discover reads your Harness tab with your own login and changes nothing. Kantata, Slack and Claude are only contacted when you press a button that says so, and Kantata/Slack always ask first." }),
      h("div", { class: "row", style: "margin-top:8px" },
        h("button", { class: "btn sm", text: "Back up everything (.json)", onclick: function () { S.load().then(function (s) { var c = JSON.parse(JSON.stringify(s)); c.config.global = {}; download("call-companion-backup-" + C.ymd(new Date()) + ".json", JSON.stringify(c, null, 2), "application/json"); }); } }),
        h("button", { class: "btn sm", text: "Best-practice guide", onclick: function () { openGuide(""); } }))));
    return box;
  }
  function customerSummary() {
    var c = cust(), ms = c.milestones || [];
    var list = h("div", { class: "card" },
      h("div", { class: "row" }, h("div", { class: "grow" }, h("h2", { text: c.name }),
        h("div", { class: "muted small", text: [c.harnessAccountId || "no Harness account", (c.modules || []).join(", ") || "no modules", ms.length + " milestones", (c.answers || []).length + " intake answers", calls().length + " calls"].join(" · ") })),
        h("button", { class: "btn sm pri", text: "Edit", onclick: function () { tr.editing = key; render(); } }),
        h("button", { class: "btn sm", text: "New customer", onclick: function () { tr.editing = "new"; render(); } })));
    if (kantataReady()) list.appendChild(h("div", { class: "row", style: "margin-top:8px" },
      h("button", { class: "btn sm", text: ms.length ? "Refresh milestones from Kantata" : "Load milestones from Kantata", onclick: loadKantataMilestones }),
      h("span", { class: "muted small", text: c.milestonesAt ? "Last loaded " + ago(c.milestonesAt) : "" })));
    else if (c.kantataWorkspaceId && !gcfg().kantataToken) list.appendChild(h("div", { class: "hint", text: "Add your Kantata token below to load milestones and log time directly." }));
    if (tr.kantataMsg) list.appendChild(h("div", { class: "banner " + (tr.kantataMsg.ok ? "good" : "bad"), style: "margin:8px 0 0", text: tr.kantataMsg.text }));
    var others = Object.keys(st.customers).filter(function (k) { return k !== key; });
    if (others.length) {
      list.appendChild(h("h3", { text: "Other customers" }));
      others.forEach(function (k) {
        list.appendChild(h("div", { class: "item" }, h("div", { class: "body" }, h("div", { class: "ttl", text: st.customers[k].name }), h("div", { class: "det", text: (st.customers[k].harnessAccountId || "no account") + " · " + S.callsOf(st, k).length + " calls" })),
          h("button", { class: "btn sm", text: "Open", onclick: function () { key = k; S.setActive(k); tr.disc = null; loadCommitments().then(render); } })));
      });
    }
    return list;
  }
  function loadKantataMilestones() {
    var c = cust();
    tr.kantataMsg = { ok: true, text: "Loading from Kantata…" }; render();
    needOrigins(["https://api.mavenlink.com/*"]).then(function (ok) {
      if (!ok) throw new Error("Permission to reach api.mavenlink.com was not granted.");
      return kantata("GET", "/stories.json?workspace_id=" + encodeURIComponent(c.kantataWorkspaceId) + "&per_page=200&include_archived=false");
    }).then(function (j) {
      var r = C.parseKantata(j);
      if (!r.ok) throw new Error(r.errors.join(" "));
      return S.setMilestones(key, r.milestones).then(function () { return reload(); }).then(function () { tr.kantataMsg = { ok: true, text: "Loaded " + r.milestones.length + " milestones from Kantata." }; render(); });
    }).catch(function (e) { tr.kantataMsg = { ok: false, text: String((e && e.message) || e) }; render(); });
  }

  function customerForm(editKey) {
    var base = editKey ? st.customers[editKey] : Object.assign({ name: "", modules: [] }, tr.prefill || {});
    var f = {};
    var txt = function (name, ph, type) { f[name] = h("input", { type: type || "text", placeholder: ph || "", value: base[name] || "", autocomplete: "off", spellcheck: "false" }); return f[name]; };
    var mods = h("div", { class: "mods" });
    var picked = {}; (base.modules || []).forEach(function (m) { picked[m] = true; });
    C.MODULES.forEach(function (m) {
      var b = h("button", { type: "button", class: "mod", "aria-pressed": String(!!picked[m.code]), title: m.name, text: m.code });
      b.addEventListener("click", function () { picked[m.code] = !picked[m.code]; b.setAttribute("aria-pressed", String(picked[m.code])); });
      mods.appendChild(b);
    });
    var answersTa = h("textarea", { placeholder: "Paste the intake Q&A: one per line \"Question? Answer\", or \"CI | Question | Answer\", or HArc JSON.", style: "min-height:80px", value: (base.answers || []).map(function (a) { return (a.module ? a.module + " | " : "") + a.question + " | " + (a.answer || ""); }).join("\n") });
    var ansInfo = h("div", { class: "hint" });
    var showAns = function () { var n = C.parseAnswers(answersTa.value); var open = n.filter(function (a) { return !a.answer; }).length; ansInfo.textContent = n.length ? n.length + " answers read" + (open ? ", " + open + " still blank" : "") + ". Discover checks each against the account." : "Optional. Discover checks each answer against the account."; };
    answersTa.addEventListener("input", showAns); showAns();
    var useTab = h("button", { class: "btn sm", type: "button", text: "Use this Harness tab", onclick: function () {
      activeTab().then(function (t) { var a = t && accountOf(t.url); if (a) { f.harnessAccountId.value = a; toast("Account " + a); } else toast("The active tab is not a Harness account page"); });
    } });
    var msg = h("div");
    if (tr.formMsg) msg.appendChild(h("div", { class: "banner " + (tr.formMsg.ok ? "good" : "bad"), style: "margin:10px 0 0" }, tr.formMsg.errors ? h("ul", {}, tr.formMsg.errors.map(function (e) { return h("li", { text: e }); })) : tr.formMsg.text));
    var save = function () {
      var input = {};
      Object.keys(f).forEach(function (k) { input[k] = f[k].value; });
      input.modules = Object.keys(picked).filter(function (k) { return picked[k]; });
      input.answers = C.parseAnswers(answersTa.value);
      if (editKey) input.milestones = base.milestones || [];
      S.saveCustomer(input, editKey || undefined).then(function (r) {
        if (!r.ok) { tr.formMsg = { ok: false, errors: r.errors }; return render(); }
        tr.formMsg = null; tr.editing = null; tr.prefill = null;
        key = r.key;
        return reload().then(function () {
          ensureCall(); tab = editKey ? "setup" : "agenda"; render();
          toast(editKey ? "Saved" : r.customer.name + " created. Call 1 is ready.");
          if (!editKey && kantataReady()) loadKantataMilestones();
        });
      }, function (e) { tr.formMsg = { ok: false, text: "Could not save: " + ((e && e.message) || e) }; render(); });
    };
    var card = h("div", { class: "card form" },
      h("h2", { text: editKey ? "Edit " + base.name : "New customer" }),
      field("Customer name *", txt("name", "Acme Corp")),
      h("div", { class: "row end" }, h("div", { class: "grow" }, field("Harness account id", txt("harnessAccountId", "from …/ng/account/<id>/…"))), useTab),
      h("label", { class: "f", text: "Modules purchased" }), mods,
      h("div", { class: "row" }, h("div", { class: "grow" }, field("Engagement start", txt("startDate", "", "date"))), h("div", { class: "grow" }, field("Engagement end", txt("endDate", "", "date")))),
      h("div", { class: "row" }, h("div", { class: "grow" }, field("AE name", txt("aeName", "Jordan Lee"))), h("div", { class: "grow" }, field("AE Slack member ID", txt("aeSlackId", "U012ABCDE")))),
      field("Slack channel webhook", txt("slackWebhook", "https://hooks.slack.com/services/…"), "Slack → channel → Integrations → Incoming webhook. Stored only here."),
      field("Slack channel link", txt("slackChannelUrl", "https://yourorg.slack.com/archives/…")),
      h("div", { class: "row" }, h("div", { class: "grow" }, field("Kantata project link or id", txt("kantataUrl", "https://…mavenlink.com/workspaces/12345")))),
      field("Intake answers (HArc)", answersTa, null), ansInfo,
      msg,
      h("div", { class: "row", style: "margin-top:12px" },
        h("button", { class: "btn pri", text: editKey ? "Save" : "Create customer", onclick: save }),
        (editKey || Object.keys(st.customers).length) ? h("button", { class: "btn", text: "Cancel", onclick: function () { tr.editing = null; tr.formMsg = null; tr.prefill = null; render(); } }) : null,
        h("div", { class: "grow" }),
        editKey ? h("button", { class: "btn danger", text: "Remove customer", onclick: function () {
          confirmBox("Remove " + base.name + "?", "Deletes the customer, all " + calls().length + " calls and Discover runs from this browser. Kantata and Slack are not touched.", "Remove", function () {
            S.removeCustomer(editKey).then(function () { tr.editing = null; return reload(); }).then(function () { key = S.pickKey(st, acct); render(); });
          }, true);
        } }) : null));
    // Kantata link → workspace id, so the store can use it.
    f.kantataUrl.addEventListener("change", function () { var m = f.kantataUrl.value.match(/workspaces\/(\d+)/) || f.kantataUrl.value.match(/^\s*(\d+)\s*$/); if (m) f.kantataWorkspaceId.value = m[1]; });
    f.kantataWorkspaceId = h("input", { type: "hidden", value: base.kantataWorkspaceId || "" });
    card.appendChild(f.kantataWorkspaceId);
    return card;
  }

  function detectAndImport(text) {
    var trimmed = String(text || "").trim();
    var v; try { v = JSON.parse(trimmed); } catch (e) { v = null; }
    if (v && v.schema === C.PLAN_SCHEMA) return S.savePlanText(trimmed, key || undefined).then(function (r) { return r.ok ? { ok: true, msg: "HArc plan loaded for " + r.plan.engagement.customer + (r.errors.length ? " (" + r.errors.length + " rows skipped)" : ""), key: r.key } : { ok: false, msg: r.errors.join(" ") }; });
    if (v && v.schema === "harc.commitments/1") return HACommit.store.save(trimmed).then(function (r) { return r.ok ? { ok: true, msg: "Commitments pack saved. Discover now checks it." } : { ok: false, msg: (r.errors || ["Invalid commitments pack"]).join(" ") }; });
    if (v && (Array.isArray(v) && v[0] && v[0].story_type || v.items || v.result || v.stories)) {
      if (!key) return Promise.resolve({ ok: false, msg: "Create the customer first, then import the Kantata board." });
      return S.attachKantata(key, trimmed).then(function (r) { return r.ok ? { ok: true, msg: "Kantata board added: " + r.count + " milestones." } : { ok: false, msg: r.errors.join(" ") }; });
    }
    var ans = C.parseAnswers(trimmed);
    if (key && ans.length >= 2 && ans.filter(function (a) { return a.answer; }).length) {
      var c = cust();
      return S.saveCustomer(Object.assign({}, c, { answers: ans }), key).then(function (r) { return r.ok ? { ok: true, msg: ans.length + " intake answers saved on " + c.name + "." } : { ok: false, msg: r.errors.join(" ") }; });
    }
    if (/BEGIN:VCALENDAR/.test(trimmed)) return Promise.resolve({ ok: false, msg: "Calendar files go in Wrap-up → Kantata." });
    return Promise.resolve({ ok: false, msg: "Not a HArc plan, commitments pack, Kantata export or intake Q&A." });
  }
  function importTexts(texts) {
    return texts.reduce(function (p, t) { return p.then(function (acc) { return detectAndImport(t).then(function (r) { acc.push(r); return acc; }); }); }, Promise.resolve([])).then(function (rs) {
      tr.importMsg = rs;
      var k = rs.filter(function (r) { return r.key; })[0];
      if (k) key = k.key;
      return reload();
    }).then(function () { ensureCall(); render(); });
  }
  function importCard() {
    var drop = h("div", { class: "drop", tabindex: "0", role: "button", "aria-label": "Import files" },
      h("b", { text: "Drop files here, or click to choose" }),
      h("div", { class: "small muted", text: "HArc plan pack · intake Q&A · Kantata board JSON · commitments pack. The type is detected." }));
    var file = h("input", { type: "file", multiple: true, accept: ".json,application/json,.txt,.md,.csv", hidden: true });
    var readAll = function (files) { Promise.all(Array.prototype.map.call(files, function (fl) { return fl.size > 2 * 1024 * 1024 ? Promise.resolve("") : fl.text(); })).then(importTexts); };
    drop.addEventListener("click", function () { file.click(); });
    drop.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); file.click(); } });
    file.addEventListener("change", function () { readAll(file.files); });
    drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", function () { drop.classList.remove("over"); });
    drop.addEventListener("drop", function (e) { e.preventDefault(); drop.classList.remove("over"); readAll(e.dataTransfer.files); });
    var paste = h("textarea", { placeholder: "…or paste here", style: "min-height:50px;margin-top:8px" });
    var card = h("div", { class: "card" }, h("h2", { text: "Import" + (cust() ? " into " + cust().name : "") }), drop, file, paste,
      h("div", { class: "row", style: "margin-top:6px" }, h("button", { class: "btn", text: "Import pasted", onclick: function () { if (paste.value.trim()) importTexts([paste.value]); } })));
    (tr.importMsg || []).forEach(function (r) { card.appendChild(h("div", { class: "banner " + (r.ok ? "good" : "bad"), style: "margin:8px 0 0", text: r.msg })); });
    return card;
  }
  function globalCard() {
    var g = gcfg();
    var inp = function (name, ph, secret) {
      var el = h("input", { type: secret ? "password" : "text", placeholder: secret && g[name] ? "•••••••• saved" : ph, value: secret ? "" : (g[name] || ""), autocomplete: "off", spellcheck: "false" });
      el.addEventListener("change", function () {
        var v = el.value.trim(); if (secret && !v) return;
        var o = {}; o[name] = v;
        st.config.global = Object.assign({}, st.config.global, o);
        S.setGlobal(o).then(function () { toast("Saved"); if (secret) { el.value = ""; render(); } });
      });
      return el;
    };
    var clear = function (name) { return g[name] ? h("button", { class: "btn sm", text: "Forget", onclick: function () { var o = {}; o[name] = ""; st.config.global = Object.assign({}, st.config.global, o); S.setGlobal(o).then(render); } }) : null; };
    var model = h("select", {}, [["claude-opus-5-5", "Claude Opus 5.5 (best)"], ["claude-sonnet-5-5", "Claude Sonnet 5.5 (faster)"]].map(function (o) { return h("option", { value: o[0], text: o[1], selected: (g.claudeModel || "claude-opus-5-5") === o[0] }); }));
    model.addEventListener("change", function () { st.config.global.claudeModel = model.value; S.setGlobal({ claudeModel: model.value }); toast("Saved"); });
    var test = h("button", { class: "btn sm", disabled: !g.kantataToken, text: "Test Kantata", onclick: function () {
      needOrigins(["https://api.mavenlink.com/*"]).then(function (ok) { if (!ok) throw new Error("Permission not granted"); return kantata("GET", "/users/me.json"); })
        .then(function (j) { var u = j.users && j.users[Object.keys(j.users)[0]]; toast("Kantata OK" + (u ? ": " + u.full_name : "")); if (u && !g.myName) S.setGlobal({ myName: u.full_name }); }, function (e) { toast(String(e.message || e)); });
    } });
    return h("div", { class: "card" }, h("h2", { text: "Your settings (all customers)" }),
      field("Your name on posts", inp("myName", "Krish")),
      h("div", { class: "row end" }, h("div", { class: "grow" }, field("Kantata API token", inp("kantataToken", "Kantata → Settings → API / OAuth token", true))), test, clear("kantataToken")),
      h("div", { class: "row end" }, h("div", { class: "grow" }, field("Anthropic API key (optional, for Ask Claude)", inp("anthropicKey", "sk-ant-…", true))), clear("anthropicKey")),
      field("Claude model", model, "Ask Claude searches developer.harness.io only. If the chosen model is busy, the API falls back to another model automatically."),
      field("Default Slack webhook (used when a customer has none)", inp("slackWebhook", "https://hooks.slack.com/services/…")));
  }

  boot();
})();
