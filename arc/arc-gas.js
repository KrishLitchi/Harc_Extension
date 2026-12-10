// Arc on Google Apps Script — URL recognition and the bridge transport (plain script, no modules).
//
// Shared by the background worker (importScripts) and the popup / options pages (script tag).
// When the configured Arc URL is an Apps Script web app (https://script.google.com/macros/s/<id>/exec
// or /a/macros/<domain>/s/<id>/dev), the background worker does not call /api/bridge/v1/* on an
// origin: it POSTs one JSON envelope to the web app, whose doPost answers { bridge: "v1", status, data }.
// The web app sits behind harness.io Google sign-in, so the request carries the user's Google cookies
// (credentials: "include") and no bridge token. No Harness token is ever sent.
(() => {
  if (globalThis.ArcGas) return;

  const HOST = "script.google.com";
  const GAS_PATH = /^\/(?:a\/macros\/[A-Za-z0-9.-]+|macros)\/s\/[A-Za-z0-9_-]+\/(?:exec|dev)$/;
  const PATTERNS = ["https://script.google.com/*", "https://script.googleusercontent.com/*"];
  const SIGN_IN = "Sign in to Google with your harness.io account in this Chrome profile, then try again.";
  const NO_BRIDGE = "This Arc deployment doesn't have the extension bridge yet.";
  const UNREACHABLE = "Arc on Google Apps Script is not reachable. Check you are signed in to Google with your harness.io account in this Chrome profile, then try again.";

  /** The web app URL (origin + path, no query or hash) when v is an Apps Script web app URL, else null. */
  function parse(v) {
    try {
      const u = new URL(String(v || "").trim());
      if (u.protocol !== "https:" || u.hostname !== HOST || (u.port && u.port !== "443")) return null;
      const p = u.pathname.replace(/\/+$/, "");
      return GAS_PATH.test(p) ? u.origin + p : null;
    } catch (e) {
      return null;
    }
  }

  const isGas = (v) => parse(v) !== null;

  /** True for a stage web app URL (…/dev: the latest saved code, only for editors of the project). */
  const isDev = (v) => /\/dev$/.test(parse(v) || "");

  /** Hosts the web app needs: the script itself and the googleusercontent host it redirects to. */
  const patterns = () => PATTERNS.slice();

  function isSignInPage(finalUrl, text) {
    try {
      if (finalUrl && /(^|\.)accounts\.google\.com$/.test(new URL(finalUrl).hostname)) return true;
    } catch (e) {
      /* no final URL */
    }
    const t = String(text || "");
    if (!/<html|<!doctype html/i.test(t)) return false;
    return /accounts\.google\.com|ServiceLogin|identifier-shown|Sign in - Google Accounts|<title>\s*Sign in/i.test(t);
  }

  /** Map the web app's answer (final URL, HTTP status, body text) to arcFetch's return shape. */
  function mapResponse(finalUrl, httpStatus, text) {
    let env = null;
    try {
      env = text ? JSON.parse(text) : null;
    } catch (e) {
      env = null;
    }
    if (env && typeof env === "object" && env.bridge === "v1" && typeof env.status === "number") {
      const status = env.status;
      const data = env.data === undefined ? null : env.data;
      if (status >= 200 && status < 300) return { ok: true, status, data };
      const obj = data && typeof data === "object" ? data : null;
      // Keep the JSON body: the in-page panel branches on it (e.g. 409 linked-elsewhere on link).
      return { ok: false, status, error: (obj && (obj.statusMessage || obj.message)) || "Arc returned HTTP " + status, data: obj };
    }
    const status = typeof httpStatus === "number" ? httpStatus : 0;
    if (isSignInPage(finalUrl, text)) return { ok: false, status, error: SIGN_IN, signIn: true };
    return { ok: false, status, error: NO_BRIDGE };
  }

  /** The bridge call over Apps Script. fetchFn is fetch (injected so tests use a fake). */
  async function bridge(fetchFn, webAppUrl, method, path, body, extensionVersion, signal) {
    const init = {
      method: "POST",
      headers: { "content-type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "bridge", method, path, body: body ?? null, extensionVersion }),
      credentials: "include",
      redirect: "follow",
      cache: "no-store",
    };
    if (signal) init.signal = signal;
    let res;
    let text;
    try {
      res = await fetchFn(webAppUrl, init);
      text = await res.text();
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      return { ok: false, status: 0, error: UNREACHABLE };
    }
    return mapResponse(res.url || "", res.status, text);
  }

  /**
   * The tab URL for an Arc link on the web app. Arc's links are hash routes on its own origin
   * (/#/?e=<id>&p=account-sync); Arc's doGet mirrors the web app's query params into the SPA deep
   * link, so the hash query moves onto the web app URL (?e=<id>&p=account-sync).
   */
  function tabUrl(webAppUrl, path) {
    const base = parse(webAppUrl);
    if (!base) return null;
    const p = String(path || "");
    const hash = p.indexOf("#");
    const part = hash >= 0 ? p.slice(hash + 1) : p;
    const q = part.indexOf("?");
    const params = new URLSearchParams(q >= 0 ? part.slice(q + 1) : "");
    const u = new URL(base);
    params.forEach((v, k) => u.searchParams.append(k, v));
    return u.toString();
  }

  /** A chrome.tabs.query match pattern for tabs already on this web app (with or without a query). */
  const tabPattern = (webAppUrl) => parse(webAppUrl) + "*";

  globalThis.ArcGas = { parse, isGas, isDev, patterns, mapResponse, bridge, tabUrl, tabPattern, SIGN_IN, NO_BRIDGE, UNREACHABLE };
})();
