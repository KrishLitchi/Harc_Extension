// Harness Enterprise Advisor — Commitments check (panel + read-only account reader).
//
// Runs in the page's MAIN world after commitments-engine.js. It reuses the logged-in Harness
// session the same way advisor.js does (account id from the URL, token from the `token` cookie
// or localStorage), and only ever issues GET requests to a short allow-list of list endpoints.
(function () {
  "use strict";
  var E = window.HACommit && window.HACommit.engine;
  if (!E) return;
  if (window.__haCmOpen) { try { window.__haCmClose(); } catch (e) {} }
  window.__haCmOpen = true;

  var PANEL_ID = "ha-cm-panel";
  var STORE_KEY = "ha-cm-pack:";
  var ST = E.STATUS, LABEL = E.LABEL;

  // ---------- auth + read-only fetch ----------
  function account() {
    var m = String(location.pathname || "").match(/\/account\/([^\/]+)/);
    return m ? m[1] : "";
  }
  function token() {
    var m = document.cookie.match(/(?:^|;\s*)token=([^;]+)/);
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
    try {
      var re = /^(token|auth|jwt|ngToken|accessToken|harness)/i;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && re.test(k)) {
          var v = localStorage.getItem(k);
          if (v && v.indexOf("eyJ") === 0 && v.length > 200) return v;
          if (v && v.indexOf('"eyJ') === 0) return v.replace(/^"|"$/g, "");
        }
      }
    } catch (e) {}
    return null;
  }

  // Read-only guard: GET only, and only these list endpoints.
  var ALLOWED = /^\/(ng\/api\/(organizations|projects|user-groups)|authz\/api\/roles)$/;
  function get(path, params) {
    if (!ALLOWED.test(path)) return Promise.reject(new Error("Blocked: " + path + " is not on the read-only allow-list"));
    var acct = account();
    var q = Object.assign({ accountIdentifier: acct, routingId: acct }, params || {});
    var qs = Object.keys(q).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(q[k]); }).join("&");
    var headers = { accept: "application/json, text/plain, */*" };
    var t = token();
    if (t) headers.authorization = "Bearer " + t;
    return fetch("/gateway" + path + "?" + qs, { method: "GET", credentials: "include", headers: headers }).then(function (r) {
      if (!r.ok) {
        var why = r.status === 401 || r.status === 403 ? "Your login is not allowed to read this (HTTP " + r.status + ")." : "Harness returned HTTP " + r.status + ".";
        throw new Error(why);
      }
      return r.json();
    });
  }

  var PAGE = 100, MAX_PAGES = 50;
  function paged(path) {
    var all = [];
    function next(i) {
      return get(path, { pageIndex: i, pageSize: PAGE }).then(function (j) {
        var d = (j && j.data) || {};
        var rows = d.content || [];
        all = all.concat(rows);
        var pages = d.totalPages != null ? d.totalPages : 1;
        if (!rows.length || i + 1 >= pages) return all;
        if (i + 1 >= MAX_PAGES) throw new Error("More than " + PAGE * MAX_PAGES + " entries; not read in full.");
        return next(i + 1);
      });
    }
    return next(0);
  }
  function pick(x, key) { return x && x[key] && typeof x[key] === "object" ? x[key] : x; }
  var SOURCES = {
    orgs: ["/ng/api/organizations", function (x) { x = pick(x, "organization"); return { identifier: x.identifier, name: x.name }; }],
    projects: ["/ng/api/projects", function (x) { x = pick(x, "project"); return { identifier: x.identifier, name: x.name, orgIdentifier: x.orgIdentifier }; }],
    userGroups: ["/ng/api/user-groups", function (x) { x = pick(x, "userGroupDTO"); return { identifier: x.identifier, name: x.name, orgIdentifier: x.orgIdentifier, projectIdentifier: x.projectIdentifier }; }],
    roles: ["/authz/api/roles", function (x) { x = pick(x, "role"); return { identifier: x.identifier, name: x.name }; }]
  };
  function loadState(keys) {
    var state = { orgs: null, projects: null, userGroups: null, roles: null, errors: {} };
    return Promise.all(keys.map(function (k) {
      return paged(SOURCES[k][0]).then(function (rows) {
        state[k] = rows.map(SOURCES[k][1]).filter(function (r) { return r && r.identifier; });
      }).catch(function (e) { state.errors[k] = String((e && e.message) || e); });
    })).then(function () { return state; });
  }

  // ---------- tiny DOM helper (never innerHTML with data) ----------
  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "class") n.className = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null && attrs[k] !== false) n.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
    });
    (kids == null ? [] : [].concat(kids)).forEach(function (c) {
      if (c == null || c === false) return;
      n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return n;
  }

  var CSS = [
    "#ha-cm-panel{--bg:#fff;--ink:#0A0A0A;--ink2:#5A5F6B;--line:#E4E7EC;--inset:#F5F7FA;--brand:#0063F7;--ok:#16794C;--bad:#B4232A;--warn:#8A5A00;--na:#5A5F6B;",
    "position:fixed;top:0;right:0;bottom:0;width:min(460px,100vw);z-index:2147483000;background:var(--bg);color:var(--ink);",
    "font:13px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;box-shadow:-8px 0 30px rgba(0,0,0,.18);display:flex;flex-direction:column}",
    "@media (prefers-color-scheme:dark){#ha-cm-panel{--bg:#0F151E;--ink:#EAF0F7;--ink2:#A6B2C2;--line:#232E3D;--inset:#161E29;--brand:#5B9BFF;--ok:#4CC38A;--bad:#FF8A8F;--warn:#F2C260;--na:#A6B2C2}}",
    "#ha-cm-panel *{box-sizing:border-box}",
    "#ha-cm-panel .hd{display:flex;align-items:center;gap:8px;padding:14px 16px;border-bottom:1px solid var(--line)}",
    "#ha-cm-panel .hd h2{flex:1;font-size:15px;font-weight:800;margin:0}",
    "#ha-cm-panel .sub{font-size:11.5px;color:var(--ink2);margin-top:2px;font-weight:500}",
    "#ha-cm-panel .bd{flex:1;overflow:auto;padding:14px 16px}",
    "#ha-cm-panel button{font:inherit;cursor:pointer;border:1px solid var(--line);background:var(--inset);color:var(--ink);border-radius:8px;padding:6px 10px;font-weight:600}",
    "#ha-cm-panel button.pri{background:var(--brand);border-color:var(--brand);color:#fff}",
    "#ha-cm-panel button:disabled{opacity:.55;cursor:not-allowed}",
    "#ha-cm-panel button:focus-visible,#ha-cm-panel textarea:focus-visible,#ha-cm-panel summary:focus-visible{outline:2px solid var(--brand);outline-offset:2px}",
    "#ha-cm-panel textarea{width:100%;min-height:120px;font:12px ui-monospace,Menlo,monospace;background:var(--inset);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px}",
    "#ha-cm-panel .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0}",
    "#ha-cm-panel .box{background:var(--inset);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0}",
    "#ha-cm-panel .box.err{border-color:var(--bad)} #ha-cm-panel .box.warn{border-color:var(--warn)}",
    "#ha-cm-panel .tally{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0}",
    "#ha-cm-panel .tally div{background:var(--inset);border:1px solid var(--line);border-radius:8px;padding:6px 8px;text-align:center;font-size:11px;color:var(--ink2)}",
    "#ha-cm-panel .tally b{display:block;font-size:18px;color:var(--ink)}",
    "#ha-cm-panel details{border:1px solid var(--line);border-radius:10px;margin:8px 0;background:var(--bg)}",
    "#ha-cm-panel summary{cursor:pointer;padding:9px 11px;display:flex;gap:8px;align-items:center;list-style:none}",
    "#ha-cm-panel summary::-webkit-details-marker{display:none}",
    "#ha-cm-panel .chip{font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px;border:1px solid currentColor;white-space:nowrap}",
    "#ha-cm-panel .s-matches{color:var(--ok)} #ha-cm-panel .s-drifted{color:var(--bad)} #ha-cm-panel .s-not_built{color:var(--warn)} #ha-cm-panel .s-unverifiable{color:var(--na)}",
    "#ha-cm-panel .dt{padding:2px 12px 12px;color:var(--ink)} #ha-cm-panel .dt p{margin:6px 0}",
    "#ha-cm-panel .k{color:var(--ink2);font-weight:600}",
    "#ha-cm-panel code,#ha-cm-panel li{font-family:ui-monospace,Menlo,monospace;font-size:12px}",
    "#ha-cm-panel ul{margin:4px 0 4px 18px;padding:0}",
    "#ha-cm-panel .say{border-left:3px solid var(--brand);background:var(--inset);padding:8px 10px;border-radius:0 8px 8px 0;margin:8px 0}",
    "#ha-cm-panel .quote{color:var(--ink2);font-style:italic}",
    "#ha-cm-panel label.sw{display:flex;gap:6px;align-items:center;font-weight:600}"
  ].join("");

  // ---------- state ----------
  var ui = { fromStore: "", pack: null, packErrors: [], results: null, state: null, filter: "all", safe: false, busy: false, override: false, message: "", checkedAt: "" };

  function saveKey() { return STORE_KEY + account(); }
  function persist() {
    try { if (ui.pack) sessionStorage.setItem(saveKey(), JSON.stringify(ui.pack)); else sessionStorage.removeItem(saveKey()); } catch (e) {}
  }
  function restore() {
    try {
      var pre = window.__haCmPreload;
      window.__haCmPreload = null;
      if (pre && pre.pack) {
        var pv = E.validatePack(pre.pack);
        if (pv.ok) {
          ui.pack = pv.pack; ui.packErrors = pv.errors;
          ui.fromStore = pre.source === "account" ? "Loaded automatically from this machine." : "Loaded automatically. This pack has no Harness account id, so check it is the right customer.";
          return;
        }
      }
      var raw = sessionStorage.getItem(saveKey());
      if (!raw) return;
      var v = E.validatePack(raw);
      if (v.ok) { ui.pack = v.pack; ui.packErrors = v.errors; }
    } catch (e) {}
  }

  function mismatch() {
    var want = ui.pack && ui.pack.engagement.harnessAccountId;
    return !!want && want !== account();
  }

  function loadPackText(text) {
    var v = E.validatePack(text);
    if (!v.ok) { ui.message = v.errors.join(" "); ui.pack = null; ui.packErrors = []; render(); return; }
    ui.pack = v.pack; ui.packErrors = v.errors; ui.message = ""; ui.results = null; ui.override = false;
    persist();
    render();
    if (!mismatch()) run();
  }

  function run() {
    if (!ui.pack || ui.busy) return;
    ui.busy = true; ui.message = ""; render();
    loadState(E.needs(ui.pack)).then(function (state) {
      ui.state = state;
      ui.results = E.evaluate(ui.pack, state);
      ui.checkedAt = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
    }).catch(function (e) { ui.message = String((e && e.message) || e); })
      .then(function () { ui.busy = false; render(); });
  }

  // ---------- rendering ----------
  function importView() {
    var ta = h("textarea", { "aria-label": "Paste Commitments Pack JSON", placeholder: "Paste the Commitments Pack JSON exported from HArc…" });
    var file = h("input", { type: "file", accept: ".json,application/json", "aria-label": "Choose Commitments Pack file", onchange: function () {
      var f = file.files && file.files[0];
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { ui.message = "That file is over 2 MB."; render(); return; }
      var rd = new FileReader();
      rd.onload = function () { loadPackText(String(rd.result)); };
      rd.readAsText(f);
    } });
    return [
      h("p", {}, "No pack is stored for this account. Load the Commitments Pack exported from HArc (kept in this tab only), or add it once in the extension’s Settings and it loads by itself next time."),
      h("div", { class: "row" }, [file]),
      ta,
      h("div", { class: "row" }, [h("button", { class: "pri", onclick: function () { loadPackText(ta.value); } }, "Load pack")])
    ];
  }

  function listOf(title, items, cap) {
    if (!items.length) return null;
    var shown = items.slice(0, cap || 25);
    return h("div", {}, [h("p", { class: "k" }, title + " (" + items.length + ")"),
      h("ul", {}, shown.map(function (x) { return h("li", {}, x); }).concat(items.length > shown.length ? [h("li", {}, "…and " + (items.length - shown.length) + " more")] : []))]);
  }

  function card(r) {
    var src = r.source || {};
    var det = [
      r.expected && h("p", {}, [h("span", { class: "k" }, "Agreed: "), r.expected]),
      r.actual && h("p", {}, [h("span", { class: "k" }, "Today: "), r.actual]),
      listOf("Not following it", r.offenders), listOf("Not built yet", r.missing), listOf("Not in the plan", r.extra),
      r.note && h("p", { class: "k" }, r.note),
      r.talkingPoint && h("div", { class: "say" }, [h("div", { class: "k" }, "What to say"), r.talkingPoint,
        h("div", { class: "row" }, [h("button", { onclick: function (ev) { copy(r.talkingPoint, ev.target); } }, "Copy")])]),
      src.answer && h("p", { class: "quote" }, "“" + src.answer + "”"),
      (src.module || src.confirmedAt || (!ui.safe && src.confirmedBy)) && h("p", { class: "k" },
        [src.module, src.questionId && !ui.safe ? src.questionId : "", src.confirmedAt ? "confirmed " + src.confirmedAt : "", !ui.safe && src.confirmedBy ? "by " + src.confirmedBy : ""].filter(Boolean).join(" · ")),
      !ui.safe && r.internalNote && h("p", { class: "box warn" }, "Internal: " + r.internalNote)
    ];
    var open = r.status === ST.DRIFT;
    return h("details", open ? { open: true } : {}, [
      h("summary", {}, [h("span", { class: "chip s-" + r.status }, LABEL[r.status]), h("span", {}, r.title)]),
      h("div", { class: "dt" }, det)
    ]);
  }

  function copy(text, btn) {
    var done = function () { if (btn) { var t = btn.textContent; btn.textContent = "Copied"; setTimeout(function () { btn.textContent = t; }, 1200); } };
    try { navigator.clipboard.writeText(text).then(done, function () { window.prompt("Copy:", text); }); }
    catch (e) { window.prompt("Copy:", text); }
  }

  function resultsView() {
    var out = [];
    var s = E.summarize(ui.results);
    out.push(h("div", { class: "box warn" }, "Based on what this login can see in Harness. Anything it cannot read shows as “Can't verify”. Nothing is changed."));
    out.push(h("div", { class: "tally" }, [["matches", s.matches], ["drifted", s.drifted], ["not_built", s.not_built], ["unverifiable", s.unverifiable]]
      .map(function (p) { return h("div", {}, [h("b", { class: "s-" + p[0] }, String(p[1])), LABEL[p[0]]]); })));
    var f = ["all", ST.DRIFT, ST.NOT_BUILT, ST.MATCH, ST.UNVERIFIABLE];
    out.push(h("div", { class: "row", role: "group", "aria-label": "Filter results" }, f.map(function (k) {
      return h("button", { "aria-pressed": ui.filter === k ? "true" : "false", class: ui.filter === k ? "pri" : "", onclick: function () { ui.filter = k; render(); } }, k === "all" ? "All" : LABEL[k]);
    })));
    var order = {}; order[ST.DRIFT] = 0; order[ST.NOT_BUILT] = 1; order[ST.UNVERIFIABLE] = 2; order[ST.MATCH] = 3;
    var rows = ui.results.filter(function (r) { return ui.filter === "all" || r.status === ui.filter; })
      .sort(function (a, b) { return order[a.status] - order[b.status]; });
    rows.forEach(function (r) { out.push(card(r)); });
    if (!rows.length) out.push(h("p", { class: "k" }, "Nothing in this view."));
    return out;
  }

  function render() {
    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    var p = ui.pack;
    var body = [];
    if (ui.message) body.push(h("div", { class: "box err", role: "alert" }, ui.message));
    if (ui.fromStore && p) body.push(h("div", { class: "box" }, ui.fromStore));
    if (ui.packErrors.length) body.push(h("div", { class: "box warn" }, [h("b", {}, "Skipped " + ui.packErrors.length + " commitment(s) with problems:"), h("ul", {}, ui.packErrors.slice(0, 10).map(function (e) { return h("li", {}, e); }))]));

    if (!p) body = body.concat(importView());
    else if (mismatch() && !ui.override) {
      body.push(h("div", { class: "box err", role: "alert" }, [h("b", {}, "This pack is for a different Harness account."),
        h("p", {}, "Pack account: " + p.engagement.harnessAccountId + " · this tab: " + account()),
        h("div", { class: "row" }, [h("button", { onclick: function () { ui.pack = null; ui.fromStore = ""; persist(); render(); } }, "Remove pack"),
          h("button", { onclick: function () { ui.override = true; render(); run(); } }, "Check anyway")])]));
    } else {
      body.push(h("div", { class: "row" }, [
        h("button", { class: "pri", disabled: ui.busy, onclick: run }, ui.busy ? "Checking…" : ui.results ? "Re-check" : "Run check"),
        h("button", { disabled: !ui.results, onclick: function (ev) { copy(E.toMarkdown(p, ui.results, { account: account(), at: ui.checkedAt }), ev.target); } }, "Copy summary"),
        h("button", { onclick: function () { ui.pack = null; ui.results = null; ui.fromStore = ""; persist(); render(); } }, "Close pack"),
        h("label", { class: "sw" }, [h("input", { type: "checkbox", checked: ui.safe, onchange: function (ev) { ui.safe = ev.target.checked; render(); } }), "Customer-safe view"])
      ]));
      if (ui.results) body = body.concat(resultsView());
    }

    var sub = p ? (p.engagement.customer || "Customer") + " · " + p.commitments.length + " commitments" + (ui.checkedAt ? " · checked " + ui.checkedAt : "") : "Account " + (account() || "unknown");
    while (panel.firstChild) panel.removeChild(panel.firstChild);
    panel.appendChild(h("div", { class: "hd" }, [h("div", { style: "flex:1" }, [h("h2", {}, "Commitments check"), h("div", { class: "sub" }, sub)]),
      h("button", { onclick: window.__haCmClose, "aria-label": "Close commitments check" }, "Close")]));
    panel.appendChild(h("div", { class: "bd" }, body));
  }

  // ---------- mount ----------
  window.__haCmClose = function () {
    var el = document.getElementById(PANEL_ID); if (el) el.remove();
    var st = document.getElementById("ha-cm-styles"); if (st) st.remove();
    document.removeEventListener("keydown", onKey, true);
    window.__haCmOpen = false;
  };
  function onKey(ev) { if (ev.key === "Escape") window.__haCmClose(); }

  if (!account()) { window.__haCmOpen = false; window.alert("Open a Harness account page first (the URL should contain /account/…)."); return; }
  document.head.appendChild(h("style", { id: "ha-cm-styles" }, CSS));
  document.body.appendChild(h("div", { id: PANEL_ID, role: "dialog", "aria-label": "Commitments check" }));
  document.addEventListener("keydown", onKey, true);
  restore();
  render();
  if (ui.pack && !mismatch()) run();
})();
