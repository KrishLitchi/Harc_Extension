// Arc Bridge — delivery-tracker notifications (background service worker only).
//
// After the engineer applies tracker updates in the Arc Sync panel, Arc returns a draft: the
// Slack text, the Kantata post and the Kantata stories the update completes. Arc never calls
// Kantata or Slack itself. This module sends the draft only when the engineer presses Send,
// with the engineer's own Kantata token and the customer's Slack webhook, both read from the
// Call Companion store (chrome.storage.local "haCompanion") on this machine. Each step reports
// its own outcome; a missing token or webhook skips that step instead of failing the rest.
(() => {
  if (globalThis.ArcNotify) return;

  const KANTATA = "https://api.mavenlink.com/api/v1";
  const SLACK_HOOK = /^https:\/\/hooks\.slack\.com\/(services|workflows)\/[A-Za-z0-9/_-]+$/;
  const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
  const STORY_ID = /^\d{1,20}$/;
  const MAX_TEXT = 4000;
  const MAX_STORIES = 50;

  /** A dev-only endpoint override (the simulator's mocks); only a localhost base is honoured. */
  function localBase(v) {
    try {
      const u = new URL(String(v || ""));
      return LOCAL_ORIGIN.test(u.origin) ? u.origin + u.pathname.replace(/\/+$/, "") : null;
    } catch (e) {
      return null;
    }
  }

  function findCustomer(customers, accountId) {
    if (!accountId) return null;
    if (customers[accountId]) return customers[accountId];
    return Object.values(customers).find((c) => c && c.harnessAccountId === accountId) || null;
  }

  async function targets(storage, accountId) {
    const s = await storage.get(["haCompanion", "arcNotifyEndpoints"]);
    const store = s.haCompanion || {};
    const global = (store.config && store.config.global) || {};
    const c = findCustomer(store.customers || {}, accountId);
    const hook = String((c && c.slackWebhook) || global.slackWebhook || "").trim();
    const ws = String((c && c.kantataWorkspaceId) || "").trim();
    const ep = s.arcNotifyEndpoints || {};
    return {
      customer: c ? c.name || accountId : null,
      token: String(global.kantataToken || "").trim(),
      workspaceId: /^\d+$/.test(ws) ? ws : null,
      hook: SLACK_HOOK.test(hook) ? hook : null,
      hookSet: Boolean(hook),
      kantataBase: localBase(ep.kantata) || KANTATA,
      slackBase: localBase(ep.slack),
    };
  }

  /** What Send would do, without any secret: shown in the panel before the engineer sends. */
  async function describe(storage, accountId) {
    const t = await targets(storage, accountId);
    return {
      customer: t.customer,
      kantata: Boolean(t.token && t.workspaceId),
      kantataWhy: !t.customer ? "No Call Companion customer for this account" : !t.workspaceId ? "No Kantata project set for this customer" : !t.token ? "No Kantata token in Call Companion setup" : "",
      workspaceId: t.workspaceId,
      slack: Boolean(t.hook),
      slackWhy: t.hook ? "" : t.hookSet ? "The Slack webhook does not look like hooks.slack.com" : "No Slack webhook for this customer",
      simulated: t.kantataBase !== KANTATA || Boolean(t.slackBase),
    };
  }

  async function call(fetchFn, url, init, label) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const res = await fetchFn(url, { ...init, signal: ctl.signal, credentials: "omit", cache: "no-store" });
      const text = await res.text();
      if (!res.ok) throw new Error(label + " " + res.status + (res.status === 401 ? " (token rejected)" : "") + ": " + text.slice(0, 160));
      return text;
    } catch (e) {
      if (e && e.name === "AbortError") throw new Error(label + " did not answer in time");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  function kantata(fetchFn, t, method, path, body) {
    const headers = { Authorization: "Bearer " + t.token, "Content-Type": "application/json", Accept: "application/json" };
    return call(fetchFn, t.kantataBase + path, { method, headers, body: JSON.stringify(body) }, "Kantata");
  }

  function slack(fetchFn, t, text) {
    const url = t.slackBase ? t.slackBase + new URL(t.hook).pathname : t.hook;
    return call(fetchFn, url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }, "Slack");
  }

  async function step(id, label, why, run) {
    if (why) return { id, label, ok: false, skipped: true, error: why };
    try {
      await run();
      return { id, label, ok: true };
    } catch (e) {
      return { id, label, ok: false, error: String((e && e.message) || e) };
    }
  }

  const clean = (v) => (typeof v === "string" ? v.trim().slice(0, MAX_TEXT) : "");

  function stories(list) {
    if (!Array.isArray(list)) return [];
    return [...new Set(list.map((s) => String(s && typeof s === "object" ? s.storyId : s)).filter((s) => STORY_ID.test(s)))].slice(0, MAX_STORIES);
  }

  /** Marks each story completed, posts to the Kantata project and posts to Slack, in that order. */
  async function send(req, deps) {
    const t = await targets(deps.storage, req && req.accountId);
    const info = await describe(deps.storage, req && req.accountId);
    const kWhy = info.kantata ? "" : info.kantataWhy;
    const titles = new Map((Array.isArray(req.stories) ? req.stories : []).map((s) => [String(s && s.storyId), String((s && s.title) || "")]));
    const results = [];
    for (const id of stories(req.storyIds || req.stories)) {
      const name = titles.get(id) ? '"' + titles.get(id) + '"' : "story " + id;
      results.push(await step("story:" + id, "Mark " + name + " completed in Kantata", kWhy, () => kantata(deps.fetch, t, "PUT", "/stories/" + id + ".json", { story: { state: "completed", percentage_complete: 100 } })));
    }
    const post = clean(req.kantataPost);
    if (post) {
      results.push(await step("post", "Post the update to the Kantata project", kWhy, () => kantata(deps.fetch, t, "POST", "/posts.json", { posts: [{ workspace_id: t.workspaceId, message: post }] })));
    }
    const text = clean(req.slackText);
    if (text) results.push(await step("slack", "Post to the customer's Slack channel", info.slack ? "" : info.slackWhy, () => slack(deps.fetch, t, text)));
    return { ok: results.length > 0 && results.every((r) => r.ok), customer: t.customer, results, at: new Date().toISOString() };
  }

  globalThis.ArcNotify = { describe, send };
})();
