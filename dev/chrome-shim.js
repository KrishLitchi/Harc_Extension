// A small chrome.* shim so the REAL background.js and arc/*.js run inside the simulator page
// (dev/harness-sim.mjs). Development only: never shipped in the extension.
//
// Two contexts share one page: scripts loaded after `__chromeShim.enter("background")` are the
// service worker, scripts after `enter("content")` are the content scripts. runtime.sendMessage
// from content reaches background listeners; tabs.sendMessage reaches content listeners, the
// same routing Chrome does. storage.local/sync persist in this page's localStorage.
(() => {
  if (globalThis.__chromeShim) return;
  const cfg = globalThis.__chromeShimConfig || {};
  const TAB_ID = 1;
  let context = "content";
  const listeners = { background: [], content: [] };
  const STORE_KEY = "__chromeShim.";

  function event() {
    const fns = [];
    return {
      addListener: (fn) => fns.push(fn),
      removeListener: (fn) => fns.splice(fns.indexOf(fn) >>> 0, 1),
      hasListener: (fn) => fns.includes(fn),
      fire: (...args) => fns.forEach((fn) => fn(...args)),
    };
  }

  function area(name) {
    const key = STORE_KEY + name;
    const read = () => {
      try {
        return JSON.parse(localStorage.getItem(key) || "{}");
      } catch (e) {
        return {};
      }
    };
    const write = (obj) => localStorage.setItem(key, JSON.stringify(obj));
    const done = (value, cb) => {
      if (typeof cb === "function") cb(value);
      return Promise.resolve(value);
    };
    return {
      get(keys, cb) {
        const all = read();
        if (keys === null || keys === undefined) return done(all, cb);
        const list = Array.isArray(keys) ? keys : typeof keys === "string" ? [keys] : Object.keys(keys);
        const out = {};
        list.forEach((k) => {
          if (k in all) out[k] = all[k];
          else if (keys && typeof keys === "object" && !Array.isArray(keys)) out[k] = keys[k];
        });
        return done(out, cb);
      },
      set(items, cb) {
        write(Object.assign(read(), items));
        return done(undefined, cb);
      },
      remove(keys, cb) {
        const all = read();
        (Array.isArray(keys) ? keys : [keys]).forEach((k) => delete all[k]);
        write(all);
        return done(undefined, cb);
      },
      clear(cb) {
        write({});
        return done(undefined, cb);
      },
    };
  }

  const tab = () => ({ id: TAB_ID, url: location.href, windowId: 1, active: true });

  // Deliver to one context's listeners; resolves with the first sendResponse (or undefined).
  function deliver(target, msg, sender) {
    return new Promise((resolve) => {
      let answered = false;
      let pending = false;
      const respond = (value) => {
        if (answered) return;
        answered = true;
        resolve(value);
      };
      listeners[target].forEach((fn) => {
        if (answered) return;
        const keep = fn(msg, sender, respond);
        if (keep === true) pending = true;
      });
      if (!pending && !answered) respond(undefined);
    });
  }

  function messenger(target, sender) {
    return (msg, cb) => {
      const p = deliver(target, structuredClone(msg), sender).then((res) => {
        chromeObj.runtime.lastError = undefined;
        if (typeof cb === "function") cb(res);
        return res;
      });
      return typeof cb === "function" ? undefined : p;
    };
  }

  const manifest = (() => {
    try {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", "/manifest.json", false);
      xhr.send();
      return JSON.parse(xhr.responseText);
    } catch (e) {
      return { version: "dev" };
    }
  })();

  const badge = { text: "", color: "" };
  const onInstalled = event();
  const onStartup = event();
  const onAlarm = event();
  const onUpdated = event();

  const chromeObj = {
    runtime: {
      id: "arc-sim",
      lastError: undefined,
      getManifest: () => manifest,
      getURL: (p) => location.origin + "/" + String(p).replace(/^\//, ""),
      sendMessage: messenger("background", { tab: tab(), url: location.href, id: "arc-sim" }),
      onMessage: { addListener: (fn) => listeners[context].push(fn), removeListener: () => {}, hasListener: () => false },
      onInstalled,
      onStartup,
      openOptionsPage: () => {
        const url = prompt("Arc URL (simulator stands in for the options page)", cfg.arcUrl || "http://localhost:3000");
        if (url) chromeObj.storage.local.set({ arcUrl: url });
        return Promise.resolve();
      },
    },
    storage: { local: area("local"), sync: area("sync"), session: area("session") },
    tabs: {
      sendMessage: (tabId, msg, cb) => messenger("content", { id: "arc-sim" })(msg, cb),
      query: () => Promise.resolve([]),
      create: ({ url }) => {
        window.open(url, "_blank", "noopener");
        return Promise.resolve({ id: 2, url });
      },
      update: (id, { url }) => {
        if (url) window.open(url, "_blank", "noopener");
        return Promise.resolve({ id, url });
      },
      onUpdated,
    },
    windows: { update: () => Promise.resolve({}) },
    scripting: { executeScript: () => Promise.resolve([]) },
    action: {
      setBadgeText: ({ text }) => {
        badge.text = text;
        paintBadge();
        return Promise.resolve();
      },
      setBadgeBackgroundColor: ({ color }) => {
        badge.color = color;
        paintBadge();
        return Promise.resolve();
      },
    },
    alarms: { create: () => {}, onAlarm },
    permissions: { getAll: () => Promise.resolve({ origins: [] }), request: () => Promise.resolve(true), remove: () => Promise.resolve(true) },
  };

  // The toolbar badge has no home in a page: show it as a small chip in the corner.
  function paintBadge() {
    let el = document.getElementById("__chrome-shim-badge");
    if (!el && document.body) {
      el = document.createElement("div");
      el.id = "__chrome-shim-badge";
      el.title = "Extension toolbar badge (simulated)";
      el.style.cssText = "position:fixed;top:8px;right:8px;z-index:2147483646;font:600 11px/1 sans-serif;color:#fff;border-radius:4px;padding:4px 6px";
      document.body.appendChild(el);
    }
    if (!el) return;
    el.textContent = badge.text;
    el.style.display = badge.text ? "block" : "none";
    el.style.background = badge.color || "#0063F7";
  }

  if (cfg.arcUrl) {
    const all = JSON.parse(localStorage.getItem(STORE_KEY + "local") || "{}");
    if (!all.arcUrl || cfg.forceArcUrl) {
      all.arcUrl = cfg.arcUrl;
      localStorage.setItem(STORE_KEY + "local", JSON.stringify(all));
    }
  }

  globalThis.chrome = chromeObj;
  globalThis.__chromeShim = {
    enter: (ctx) => {
      context = ctx;
    },
    ready: () => {
      context = "content";
      onInstalled.fire({ reason: "install" });
      onUpdated.fire(TAB_ID, { status: "complete" }, tab());
    },
    // What the toolbar popup's "Arc Sync" button does: background `arc-run` for this tab.
    openArcSync: () => messenger("background", { tab: tab(), id: "arc-sim" })({ type: "arc-run", tabId: TAB_ID, url: location.href }),
    badge,
  };
})();
