// Harness Commitments — local pack store.
//
// Commitments Packs live in chrome.storage.local on this machine, keyed by Harness account id.
// A pack with no account id is kept under "*" and applies to any account (the panel says so).
// Loaded by the service worker, popup and options page; needs commitments-engine.js first.
(function (root) {
  "use strict";
  var KEY = "haCmPacks";
  var ANY = "*";
  var E = root.HACommit && root.HACommit.engine;

  function all() {
    return chrome.storage.local.get([KEY]).then(function (o) { return (o && o[KEY]) || {}; });
  }

  // Validates, then saves under the pack's own account id. Resolves { ok, key, entry, errors }.
  function save(text) {
    var v = E.validatePack(text);
    if (!v.ok) return Promise.resolve({ ok: false, errors: v.errors });
    var key = v.pack.engagement.harnessAccountId || ANY;
    return all().then(function (packs) {
      var entry = {
        pack: v.pack,
        skipped: v.errors,
        storedAt: new Date().toISOString()
      };
      packs[key] = entry;
      return chrome.storage.local.set({ haCmPacks: packs }).then(function () { return { ok: true, key: key, entry: entry, errors: v.errors }; });
    });
  }

  function remove(key) {
    return all().then(function (packs) {
      delete packs[key];
      return chrome.storage.local.set({ haCmPacks: packs });
    });
  }

  // The pack for this account: an exact account match wins, then an account-less pack.
  function forAccount(acct) {
    return all().then(function (packs) {
      if (acct && packs[acct]) return { key: acct, entry: packs[acct], exact: true };
      if (packs[ANY]) return { key: ANY, entry: packs[ANY], exact: false };
      return null;
    });
  }

  function accountFromUrl(url) {
    try {
      var m = new URL(url).pathname.match(/\/account\/([^\/]+)/);
      return m ? decodeURIComponent(m[1]) : "";
    } catch (e) { return ""; }
  }

  root.HACommit = root.HACommit || {};
  root.HACommit.store = { ANY: ANY, all: all, save: save, remove: remove, forAccount: forAccount, accountFromUrl: accountFromUrl };
})(typeof window !== "undefined" ? window : globalThis);
