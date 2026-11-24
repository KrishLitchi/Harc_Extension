// Minimal chrome.* stand-in so popup.html / options.html can be driven in a plain browser tab.
(function () {
  var store = {};
  try { store = JSON.parse(localStorage.getItem("stub-storage") || "{}"); } catch (e) {}
  var flush = function () { localStorage.setItem("stub-storage", JSON.stringify(store)); };
  var acct = new URLSearchParams(location.search).get("acct") || "ACMEDEMO";
  window.__stubMessages = [];
  var frameP = null;
  function harnessFrame() {
    if (frameP) return frameP;
    frameP = new Promise(function (ok) {
      var f = document.createElement("iframe");
      f.style.display = "none"; f.src = "/ng/account/" + acct + "/all/home?bare=1";
      f.onload = function () { ok(f.contentWindow); };
      (document.body || document.documentElement).appendChild(f);
    });
    return frameP;
  }
  window.chrome = {
    storage: { local: {
      get: function (keys) { var o = {}; keys.forEach(function (k) { if (k in store) o[k] = JSON.parse(JSON.stringify(store[k])); }); return Promise.resolve(o); },
      remove: function (k) { [].concat(k).forEach(function (x) { delete store[x]; }); flush(); return Promise.resolve(); },
      set: function (o) { Object.keys(o).forEach(function (k) { store[k] = JSON.parse(JSON.stringify(o[k])); }); flush(); return Promise.resolve(); }
    } },
    tabs: { sendMessage: function (id, m) { window.__stubMessages.push({ tabsSendMessage: m }); return Promise.resolve(); }, create: function (o) { window.__stubMessages.push({ tabsCreate: o }); return Promise.resolve({}); }, query: function (q) { if (q && q.url && /meet/.test(q.url)) return Promise.resolve(window.__stubMeetTabs || []); return Promise.resolve([{ id: 1, windowId: 1, url: "https://app.harness.io/ng/account/" + acct + "/all/home" }]); } },
    sidePanel: { open: function (o) { window.__stubMessages.push({ sidePanelOpen: o }); return Promise.resolve(); } },
    runtime: {
      getURL: function (p) { return '/' + p; },
      getManifest: function () { return { version: "0.1.0" }; },
      sendMessage: function (m) { window.__stubMessages.push(m); return Promise.resolve({ ok: true }); },
      openOptionsPage: function () {},
      onInstalled: { addListener: function () {} },
      onMessage: { addListener: function (f) { (window.__stubListeners = window.__stubListeners || []).push(f); } }
    },
    // MAIN-world injection into the "Harness tab": a hidden same-origin iframe on the mock server.
    scripting: { executeScript: function (o) {
      window.__stubMessages.push({ executeScript: { files: o.files, world: o.world } });
      return harnessFrame().then(function (w) {
        if (o.files) return o.files.reduce(function (p, f) { return p.then(function () { return new Promise(function (ok, bad) { var s = w.document.createElement("script"); s.src = "/ui/" + f; s.onload = ok; s.onerror = bad; w.document.body.appendChild(s); }); }); }, Promise.resolve()).then(function () { return [{ result: null }]; });
        return [{ result: w.eval("(" + o.func.toString() + ").apply(null, " + JSON.stringify(o.args || []) + ")") }];
      });
    } },
    permissions: { getAll: function () { return Promise.resolve({ origins: ["https://*.harness.io/*"] }); }, request: function () { return Promise.resolve(true); }, remove: function () { return Promise.resolve(true); } }
  };
})();
