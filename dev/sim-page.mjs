// The fake Harness UI page the simulator serves at /ng/account/<id>/...
//
// It looks enough like Harness for a demo, sets a fake session `token` cookie (a JWT-shaped
// string, never a real credential) and loads, in order: dev/chrome-shim.js, the REAL
// background.js (as the "background" context) and the REAL arc/*.js content scripts (as the
// "content" context), exactly the files manifest.json lists. It also seeds the synthetic
// Enterprise Advisor scan (dev/sim-advisor-scan.mjs) the advisor would have saved.
import { simAdvisorScan } from "./sim-advisor-scan.mjs";

const CONTENT_SCRIPTS = [
  "/pill.js",
  "/arc/harness-session.js",
  "/arc/harness-inventory.js",
  "/arc/harness-apply.js",
  "/arc/arc-ui.js",
  "/arc/advisor-rubric.js",
  "/arc/advisor-audit.js",
  "/arc/arc-ui-sync.js",
  "/arc/arc-tracker.js",
  "/arc/arc-content.js",
];

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
}

/** A JWT-shaped fake session token: the simulator only checks that a Bearer header is sent. */
export function fakeSessionToken(accountId) {
  const pad = "s".repeat(220);
  return b64url({ alg: "HS256", typ: "JWT" }) + "." + b64url({ accountId, sim: true, pad }) + ".simulated";
}

/** The demo Call Companion customer: fictional Kantata project and a fake Slack webhook. */
export function simCustomer(accountId) {
  return {
    key: accountId,
    name: "Northwind Payments",
    harnessAccountId: accountId,
    kantataWorkspaceId: "48213907",
    kantataUrl: "https://app.mavenlink.com/workspaces/48213907",
    slackWebhook: "https://hooks.slack.com/services/TSIM00000/BSIM00000/simulatedwebhook",
    modules: [],
    answers: [],
    milestones: [],
    createdAt: "2026-11-01T00:00:00.000Z",
  };
}

const esc = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

export function renderHarnessPage({ accountId, arcUrl }) {
  const token = fakeSessionToken(accountId);
  const scripts = CONTENT_SCRIPTS.map((src) => '<script src="' + src + '"></script>').join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Harness (simulated) · Northwind Payments</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f3f6fb; color: #0b0b0d; }
  .nav { position: fixed; inset: 0 auto 0 0; width: 64px; background: #07182b; }
  .nav i { display: block; width: 28px; height: 28px; margin: 18px auto; border-radius: 8px; background: #1b3a5c; }
  .nav i:first-child { background: #0278d5; }
  main { margin-left: 64px; padding: 24px 32px; }
  .bar { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
  .crumb { color: #4f5162; font-size: 12px; }
  h1 { font-size: 20px; margin: 4px 0 0; }
  .sim { margin-left: auto; font-size: 12px; background: #fff4e0; color: #8a4b00; border: 1px solid #f5c26b; border-radius: 6px; padding: 4px 8px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; }
  .card { background: #fff; border-radius: 8px; padding: 16px; box-shadow: 0 1px 2px rgba(16, 24, 40, 0.08); }
  .card b { display: block; font-size: 24px; margin-top: 6px; }
  button.open { font: inherit; background: #0278d5; color: #fff; border: 0; border-radius: 6px; padding: 8px 14px; cursor: pointer; }
  button.ghost { font: inherit; background: #fff; color: #0278d5; border: 1px solid #0278d5; border-radius: 6px; padding: 8px 14px; cursor: pointer; }
  p.hint { color: #4f5162; max-width: 720px; }
</style>
<script>
  document.cookie = "token=${token}; path=/; SameSite=Lax";
  window.__chromeShimConfig = { arcUrl: ${JSON.stringify(arcUrl)} };
</script>
<link rel="stylesheet" href="/pill.css">
</head>
<body>
<nav class="nav"><i></i><i></i><i></i><i></i><i></i></nav>
<main>
  <div class="bar">
    <div>
      <div class="crumb">Account: ${esc(accountId)} · Northwind Payments</div>
      <h1>Get started</h1>
    </div>
    <span class="sim">Simulated Harness account (dev/harness-sim.mjs)</span>
    <button class="open" id="arc-open">Open Arc Sync</button>
    <button class="ghost" id="sim-reset" title="Restore the simulated account">Reset simulator</button>
  </div>
  <p class="hint">This page stands in for app.harness.io. The real extension code (background.js and arc/*.js)
  runs here on a chrome.* shim, reads this simulated account through the same /gateway API calls it makes in
  Harness, and talks to Arc at ${esc(arcUrl)}.</p>
  <div class="cards">
    <div class="card">Organizations<b>3</b></div>
    <div class="card">Projects<b>3</b></div>
    <div class="card">Pipelines<b>5</b></div>
    <div class="card">Delegates<b>1</b></div>
  </div>
</main>
<script>
  document.getElementById("arc-open").addEventListener("click", () => window.__chromeShim.openArcSync());
  document.getElementById("sim-reset").addEventListener("click", async () => {
    await fetch("/__sim/reset", { method: "POST" });
    location.reload();
  });
</script>
<script>try { localStorage.setItem("ha_last_scan_v1", ${JSON.stringify(JSON.stringify(simAdvisorScan()))}); } catch (e) {}</script>
<script src="/dev/chrome-shim.js"></script>
<script>window.__chromeShim.enter("background");</script>
<script src="/arc/arc-notify.js"></script>
<script src="/background.js"></script>
<script>window.__chromeShim.enter("content");</script>
${scripts}
<script>
  // A demo Call Companion customer for this account, and the simulator's Kantata and Slack
  // stand-ins: the delivery-tracker Send goes to /__sim/*, never to the real services.
  (async () => {
    const s = await chrome.storage.local.get(["haCompanion"]);
    const store = s.haCompanion || { v: 2, customers: {}, config: { global: {} } };
    store.customers = store.customers || {};
    store.config = store.config || { global: {} };
    store.config.global = Object.assign({ kantataToken: "sim-kantata-token" }, store.config.global);
    if (!store.customers[${JSON.stringify(accountId)}]) store.customers[${JSON.stringify(accountId)}] = ${JSON.stringify(simCustomer(accountId))};
    await chrome.storage.local.set({ haCompanion: store, arcNotifyEndpoints: { kantata: location.origin + "/__sim/kantata/api/v1", slack: location.origin + "/__sim/slack" } });
  })();
  window.__chromeShim.ready();
</script>
</body>
</html>`;
}
