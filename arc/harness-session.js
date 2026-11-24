// Arc Bridge — Harness session client.
//
// Runs as an ISOLATED-world content script in the user's logged-in Harness tab. It reuses
// the exact session bridge advisor.js uses (the `token` cookie, else a JWT-shaped
// localStorage entry) and calls the same-origin /gateway API with the user's own session.
// No API key is involved and nothing here is reachable from the page's own scripts.
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.session) return;

  // Same discovery order as advisor.js (Jt): cookie first, then localStorage.
  function readSessionToken() {
    const m = document.cookie.match(/(?:^|;\s*)token=([^;]+)/);
    if (m) {
      try {
        return decodeURIComponent(m[1]);
      } catch (e) {
        return m[1];
      }
    }
    const keyRe = /^(token|auth|jwt|ngToken|accessToken|harness)/i;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !keyRe.test(k)) continue;
      const v = localStorage.getItem(k);
      if (v && v.startsWith("eyJ") && v.length > 200) return v;
      if (v && v.startsWith('"eyJ')) return v.replace(/^"|"$/g, "");
    }
    return null;
  }

  function accountIdFromUrl() {
    const src = location.pathname + "#" + location.hash;
    const m = src.match(/\/account\/([^/#?]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function harnessMessage(data) {
    if (!data || typeof data !== "object") return typeof data === "string" ? data.slice(0, 300) : "";
    if (data.message) return String(data.message);
    const rm = Array.isArray(data.responseMessages) ? data.responseMessages[0] : null;
    if (rm && rm.message) return String(rm.message);
    if (data.error && typeof data.error === "string") return data.error;
    return "";
  }

  function toQuery(q) {
    return Object.keys(q)
      .filter((k) => q[k] !== undefined && q[k] !== null && q[k] !== "")
      .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(String(q[k])))
      .join("&");
  }

  // One gateway call. Account-scoped query params are added the same way advisor.js does.
  async function call(method, path, opts) {
    const o = opts || {};
    const acct = accountIdFromUrl();
    const query = Object.assign({ routingId: acct, accountIdentifier: acct }, o.query || {});
    if (o.accountParam === "accountId") {
      delete query.accountIdentifier;
      query.accountId = acct;
    }
    const qs = toQuery(query);
    const url = location.origin + "/gateway" + path + (qs ? "?" + qs : "");
    const headers = { accept: "application/json, text/plain, */*" };
    const token = readSessionToken();
    if (token) headers.authorization = "Bearer " + token;
    let body;
    if (o.body !== undefined && o.body !== null) {
      headers["content-type"] = o.contentType || "application/json";
      body = typeof o.body === "string" ? o.body : JSON.stringify(o.body);
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs || 20000);
    try {
      const res = await fetch(url, { method, credentials: "include", headers, body, signal: ctl.signal });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch (e) {
        data = text;
      }
      if (!res.ok) {
        const err = new Error(harnessMessage(data) || "HTTP " + res.status);
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    } catch (e) {
      if (e && e.name === "AbortError") {
        const err = new Error("Timed out calling " + path);
        err.status = 0;
        throw err;
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  // Harness list endpoints disagree on paging names; normalise the common shapes.
  function contentOf(res) {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    const d = res.data !== undefined ? res.data : res;
    if (Array.isArray(d)) return d;
    if (d && Array.isArray(d.content)) return d.content;
    if (d && Array.isArray(d.resource)) return d.resource;
    return [];
  }

  function totalPagesOf(res) {
    const d = res && res.data;
    if (d && typeof d.totalPages === "number") return d.totalPages;
    return null;
  }

  // Page through a list endpoint. `paging` is "pageIndex" (NG), "page" (v2/pipelines) or
  // "per_page" (OPA). Stops on a short page, the server's totalPages, or `maxPages`.
  async function listAll(method, path, opts) {
    const o = opts || {};
    const size = o.size || 100;
    const maxPages = o.maxPages || 10;
    const out = [];
    let truncated = false;
    for (let page = 0; page < maxPages; page++) {
      const q = Object.assign({}, o.query || {});
      if (o.paging === "page") {
        q.page = page;
        q.size = size;
      } else if (o.paging === "per_page") {
        q.page = page;
        q.per_page = size;
      } else {
        q.pageIndex = page;
        q.pageSize = size;
      }
      const res = await call(method, path, { query: q, body: o.body, timeoutMs: o.timeoutMs });
      const items = contentOf(res);
      out.push(...items);
      const pages = totalPagesOf(res);
      if (items.length < size || (pages !== null && page + 1 >= pages)) return { items: out, truncated: false };
      if (page + 1 === maxPages) truncated = true;
    }
    return { items: out, truncated };
  }

  // Bounded-concurrency map that never rejects: failures come back as { error }.
  async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const i = next++;
        try {
          results[i] = { value: await fn(items[i], i) };
        } catch (e) {
          results[i] = { error: e };
        }
      }
    }
    const n = Math.max(1, Math.min(limit, items.length));
    await Promise.all(Array.from({ length: n }, worker));
    return results;
  }

  function decodeJwtClaims(token) {
    try {
      const part = String(token || "").split(".")[1];
      if (!part) return null;
      const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
      return JSON.parse(json);
    } catch (e) {
      return null;
    }
  }

  function sessionInfo() {
    const token = readSessionToken();
    const claims = decodeJwtClaims(token);
    return {
      hasToken: Boolean(token),
      accountId: accountIdFromUrl() || (claims && (claims.accountId || claims.accountIdentifier)) || null,
      origin: location.origin,
    };
  }

  NS.session = { call, listAll, mapLimit, contentOf, accountIdFromUrl, sessionInfo, harnessMessage };
})();
