// Harness Enterprise Advisor — MV3 service worker.
//
// Single source of truth: this extension injects the SAME advisor.js that the bookmarklet
// ships (synced from src/advisor.js by scripts/build-extension.mjs). We inject it into the
// page's MAIN world so it runs with the page's window/document and makes the exact same
// same-origin /gateway calls using the user's existing session cookies — the auth flow is
// identical to the bookmarklet, only the delivery changes.

// Covers app.harness.io plus every vanity / cluster subdomain (e.g. mycompany.harness.io).
// Fully self-managed custom domains (e.g. harness.mycompany.com) are granted via the options page.
const DEFAULT_ORIGIN = "https://*.harness.io/*";

async function injectAdvisor(tabId) {
  const stored = await chrome.storage.sync.get(["haScanProfile"]);
  const profile = stored.haScanProfile || null;
  // 1) Tag the delivery surface so the usage-audit header reports "extension".
  await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: (scanProfile) => {
      window.__haSurface = "extension";
      if (scanProfile && typeof scanProfile === "object") {
        window.__haScanOps = scanProfile;
      }
    },
    args: [profile]
  });
  // 2) Inject the local PDF engine and structured renderer before the advisor.
  // All three files run in MAIN world; no remote code or runtime network fetch.
  await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    files: ["vendor/jspdf.umd.min.js", "advisor-pdf.js", "advisor.js"]
  });
}

// The toolbar action now opens a branded popup (popup.html). The popup's "Run audit"
// button sends an "ha-run" message here, and the service worker performs the same
// MAIN-world injection. Keeping injection in the background keeps host-permission
// fallback (options page) in one place and works regardless of popup lifecycle.
// Commitments check: a separate, read-only panel. It is injected on its own (it does not need
// the audit to have run) and only reads orgs / projects / user groups / roles via GET.
async function injectCommitments(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    files: ["commitments-engine.js", "commitments-ui.js"]
  });
}

chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (!req || (req.type !== "ha-run" && req.type !== "ha-commitments")) return;
  (async () => {
    const tabId = req.tabId;
    if (!tabId || !/^https?:\/\//.test(req.url || "")) {
      sendResponse({ ok: false, error: "Open a Harness tab first." });
      return;
    }
    try {
      if (req.type === "ha-commitments") await injectCommitments(tabId);
      else await injectAdvisor(tabId);
      sendResponse({ ok: true });
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/Cannot access|host permission|not allowed|Missing host permission/i.test(msg)) {
        sendResponse({ ok: false, needsPermission: true, error: "Grant access to this Harness domain." });
      } else {
        console.error("[Harness Advisor] injection failed:", msg);
        sendResponse({ ok: false, error: msg });
      }
    }
  })();
  return true; // keep the message channel open for the async response
});

// First install: point users at the options page if they run a self-managed Harness.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.storage.local.set({ ha_installed_at: Date.now() });
  }
});

// Call Companion side panel. The pill on Harness pages and the popup ask for it; sidePanel.open
// needs the user's click, which the message carries. haPanelIntent tells the panel which tab to show.
chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (!req || req.type !== "hc-open") return;
  const windowId = (sender.tab && sender.tab.windowId) || req.windowId;
  chrome.storage.local.set({ haPanelIntent: { tab: req.tab || "agenda", at: Date.now() } });
  if (!chrome.sidePanel || windowId == null) { sendResponse({ ok: false, error: "Side panel unavailable" }); return; }
  chrome.sidePanel.open({ windowId }).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true;
});

// ============================================================================ Arc Bridge
//
// The in-page Arc Sync panel (arc/*.js, ISOLATED world) never talks to Arc directly: page
// CSP, CORS and Chrome's Private Network Access rules would block a harness.io page from
// calling localhost. Instead it messages this service worker, which holds host permission
// for the Arc origin and proxies ONLY /api/bridge/v1/* calls. Harness calls never pass
// through here — they stay in the tab, on the user's own session.

const ARC_DEFAULT_URL = "http://localhost:3000";
const ARC_PREFIX = "/api/bridge/v1/";
const ARC_FILES = ["arc/harness-session.js", "arc/harness-inventory.js", "arc/harness-apply.js", "arc/arc-ui.js", "arc/advisor-rubric.js", "arc/advisor-audit.js", "arc/arc-ui-sync.js", "arc/arc-tracker.js", "arc/arc-calls.js", "arc/arc-content.js"];

// Delivery-tracker notifications (arc/arc-notify.js): the simulator page loads it as a script.
if (typeof importScripts === "function" && !globalThis.ArcNotify) importScripts("arc/arc-notify.js");
if (typeof importScripts === "function" && !(globalThis.ArcCalls && globalThis.ArcCalls.collect)) importScripts("arc/arc-calls-collect.js");
// Arc hosted on Google Apps Script (arc/arc-gas.js): URL recognition and the envelope transport.
if (typeof importScripts === "function" && !globalThis.ArcGas) importScripts("arc/arc-gas.js");
const notifyDeps = () => ({ storage: chrome.storage.local, fetch: (url, init) => fetch(url, init) });

// An Apps Script web app keeps its full path (/macros/s/<id>/exec); any other Arc is its origin.
function normalizeArcUrl(v) {
  const gas = globalThis.ArcGas && globalThis.ArcGas.parse(v);
  if (gas) return gas;
  try {
    const u = new URL(String(v || "").trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin;
  } catch (e) {
    return null;
  }
}

async function arcConfig() {
  const s = await chrome.storage.local.get(["arcUrl", "arcToken"]);
  const url = normalizeArcUrl(s.arcUrl) || ARC_DEFAULT_URL;
  const gas = Boolean(globalThis.ArcGas && globalThis.ArcGas.isGas(url));
  // Apps Script: Google sign-in is the gate, so no bridge token is ever sent there.
  return { url, token: gas ? "" : s.arcToken || "", gas };
}

const isLocalArc = (url) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);

function extensionVersion() {
  try {
    return chrome.runtime.getManifest().version;
  } catch (e) {
    return "";
  }
}

async function arcFetch(method, path, body) {
  if (method !== "GET" && method !== "POST") return { ok: false, status: 0, error: "Blocked: method " + method };
  if (typeof path !== "string" || !path.startsWith(ARC_PREFIX) || path.includes("..") || path.includes("//")) {
    return { ok: false, status: 0, error: "Blocked: not an Arc bridge path" };
  }
  const cfg = await arcConfig();
  if (cfg.gas) return arcFetchGas(cfg, method, path, body);
  const headers = { accept: "application/json", "x-arc-bridge": "v1" };
  if (cfg.token) headers.authorization = "Bearer " + cfg.token;
  let payload;
  if (method === "POST") {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body === undefined ? {} : body);
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), path.startsWith(ARC_PREFIX + "advise") ? 120000 : 45000);
  try {
    const res = await fetch(cfg.url + path, { method, headers, body: payload, signal: ctl.signal, credentials: "omit", cache: "no-store" });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (e) {
      data = text;
    }
    if (!res.ok) {
      const msg = data && typeof data === "object" ? data.statusMessage || data.message : null;
      // Keep the JSON body: the in-page panel branches on it (e.g. 409 linked-elsewhere on link).
      return { ok: false, status: res.status, error: msg || "Arc returned HTTP " + res.status, data: data && typeof data === "object" ? data : null };
    }
    return { ok: true, status: res.status, data };
  } catch (e) {
    const timeout = e && e.name === "AbortError";
    return {
      ok: false,
      status: 0,
      error: timeout ? "Arc did not answer in time." : "Arc is not reachable at " + cfg.url + (isLocalArc(cfg.url) ? " — start it with `aube run dev` in PSArc." : "."),
    };
  } finally {
    clearTimeout(timer);
  }
}

// Arc on Google Apps Script: one POST envelope to the web app, on the user's Google session.
async function arcFetchGas(cfg, method, path, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), path.startsWith(ARC_PREFIX + "advise") ? 120000 : 45000);
  try {
    return await globalThis.ArcGas.bridge((url, init) => fetch(url, init), cfg.url, method, path, body, extensionVersion(), ctl.signal);
  } catch (e) {
    const timeout = e && e.name === "AbortError";
    return { ok: false, status: 0, error: timeout ? "Arc did not answer in time." : globalThis.ArcGas.UNREACHABLE };
  } finally {
    clearTimeout(timer);
  }
}

function badgeColor(pct) {
  if (pct >= 85) return "#30A46C";
  if (pct >= 50) return "#0063F7";
  return "#D97706";
}

function accountFromUrl(url) {
  const m = String(url || "").match(/\/account\/([^/#?]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

async function cachedFor(accountId) {
  const s = await chrome.storage.local.get(["arcCache"]);
  return (s.arcCache || {})[accountId] || null;
}

async function paintTabBadge(tabId, url) {
  const acct = accountFromUrl(url);
  const entry = acct ? await cachedFor(acct) : null;
  const pct = entry && entry.summary ? entry.summary.percentComplete : null;
  try {
    await chrome.action.setBadgeText({ tabId, text: typeof pct === "number" ? pct + "%" : "" });
    if (typeof pct === "number") await chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColor(pct) });
  } catch (e) {
    /* tab closed */
  }
}

async function pingArc() {
  const res = await arcFetch("GET", ARC_PREFIX + "ping");
  const at = new Date().toISOString();
  const status = res.ok
    ? { ok: true, at, version: res.data && res.data.version, aiAvailable: Boolean(res.data && res.data.aiAvailable), authRequired: Boolean(res.data && res.data.authRequired) }
    : { ok: false, at, error: res.error, status: res.status };
  await chrome.storage.local.set({ arcLastPing: status });
  try {
    await chrome.action.setBadgeText({ text: status.ok ? "" : "off" });
    if (!status.ok) await chrome.action.setBadgeBackgroundColor({ color: "#9CA3AF" });
  } catch (e) {
    /* ignore */
  }
  return status;
}

async function openArcTab(path) {
  const cfg = await arcConfig();
  const p = typeof path === "string" && path.startsWith("/") && !path.startsWith("//") ? path : "/";
  // Apps Script: the hash route's query (/#/?e=<id>&p=account-sync) moves onto the web app URL.
  const url = cfg.gas ? globalThis.ArcGas.tabUrl(cfg.url, p) : cfg.url + p;
  const tabs = await chrome.tabs.query({ url: cfg.gas ? globalThis.ArcGas.tabPattern(cfg.url) : cfg.url + "/*" });
  if (tabs.length) {
    await chrome.tabs.update(tabs[0].id, { url, active: true });
    if (tabs[0].windowId !== undefined) await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}

// Open the Arc Sync panel in a tab, injecting the bridge first when the declarative content
// scripts did not run (self-managed origins granted from the options page, or a tab that was
// open before the extension was installed/updated).
async function openArcSync(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "arc-open" });
    return { ok: true };
  } catch (e) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ARC_FILES });
    await chrome.tabs.sendMessage(tabId, { type: "arc-open" });
    return { ok: true, injected: true };
  }
}

const ARC_HANDLERS = {
  "arc-api": (req) => arcFetch(req.method, req.path, req.body),
  "arc-config": async () => {
    const cfg = await arcConfig();
    return { url: cfg.url, hasToken: Boolean(cfg.token), gas: cfg.gas };
  },
  "arc-ping": () => pingArc(),
  // Only the engineer's Send click in the panel reaches this; it never runs on its own.
  "arc-notify-targets": (req) => globalThis.ArcNotify.describe(chrome.storage.local, req.accountId),
  "arc-notify-send": (req) => globalThis.ArcNotify.send(req, notifyDeps()),
  // The Companion's stored calls and notes for this account, shaped for Arc's calls bridge. Read only.
  "arc-calls-collect": async (req) => {
    const s = await chrome.storage.local.get(["haCompanion"]);
    return globalThis.ArcCalls.collect(s.haCompanion || {}, req.accountId);
  },
  "arc-cache": async (req, sender) => {
    if (!req.accountId || !req.entry) return { ok: false };
    const s = await chrome.storage.local.get(["arcCache"]);
    const cache = s.arcCache || {};
    cache[req.accountId] = req.entry;
    await chrome.storage.local.set({ arcCache: cache });
    if (sender && sender.tab && sender.tab.id !== undefined) await paintTabBadge(sender.tab.id, sender.tab.url);
    return { ok: true };
  },
  "arc-cached": async (req) => ({ entry: req.accountId ? await cachedFor(req.accountId) : null }),
  "arc-open-tab": async (req) => {
    await openArcTab(req.path);
    return { ok: true };
  },
  "arc-open-options": async () => {
    await chrome.runtime.openOptionsPage();
    return { ok: true };
  },
  "arc-run": async (req) => {
    if (!req.tabId || !/^https?:\/\//.test(req.url || "")) return { ok: false, error: "Open a Harness tab first." };
    if (!accountFromUrl(req.url)) return { ok: false, error: "Open a page inside a Harness account first." };
    try {
      return await openArcSync(req.tabId);
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/Cannot access|host permission|not allowed|Missing host permission/i.test(msg)) {
        return { ok: false, needsPermission: true, error: "Grant access to this Harness domain." };
      }
      return { ok: false, error: msg };
    }
  },
};

chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  const handler = req && ARC_HANDLERS[req.type];
  if (!handler) return undefined;
  Promise.resolve()
    .then(() => handler(req, sender))
    .then((res) => sendResponse(res))
    .catch((e) => sendResponse({ ok: false, status: 0, error: String((e && e.message) || e) }));
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if ((info.url || info.status === "complete") && tab && tab.url) paintTabBadge(tabId, tab.url);
});

chrome.alarms.create("arc-ping", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "arc-ping") pingArc();
});
chrome.runtime.onStartup.addListener(() => pingArc());
chrome.runtime.onInstalled.addListener(() => pingArc());
