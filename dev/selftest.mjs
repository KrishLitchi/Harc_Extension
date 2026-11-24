#!/usr/bin/env node
// End-to-end self test for the Arc bridge, no browser needed.
//
//   node dev/selftest.mjs              # POST dev/sample-snapshot.json to Arc's reconcile, print the summary
//   node dev/selftest.mjs --capture    # re-capture dev/sample-snapshot.json by running the REAL
//                                      # arc/harness-session.js + arc/harness-inventory.js against an
//                                      # in-process simulator (dev/harness-sim.mjs), then post it
//   node dev/selftest.mjs --capture --no-post   # capture only (Arc not needed)
//
// Env: ARC_URL (default http://localhost:3000), ENGAGEMENT (default northwind-payments-2026q4).
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { startSim } from "./harness-sim.mjs";
import { ACCOUNT_ID } from "./sim-account.mjs";
import { fakeSessionToken } from "./sim-page.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLE = join(ROOT, "dev", "sample-snapshot.json");
const ARC_URL = (process.env.ARC_URL || "http://localhost:3000").replace(/\/$/, "");
const ENGAGEMENT = process.env.ENGAGEMENT || "northwind-payments-2026q4";
const args = new Set(process.argv.slice(2));

/** Run the extension's session + inventory content scripts in a sandbox pointed at the simulator. */
async function captureSnapshot() {
  const server = await startSim(0);
  const origin = "http://127.0.0.1:" + server.address().port;
  try {
    const store = new Map();
    const sandbox = {
      document: { cookie: "token=" + fakeSessionToken(ACCOUNT_ID) },
      location: new URL(origin + "/ng/account/" + ACCOUNT_ID + "/home/get-started"),
      localStorage: {
        get length() {
          return store.size;
        },
        key: (i) => [...store.keys()][i] ?? null,
        getItem: (k) => store.get(k) ?? null,
      },
      fetch,
      AbortController,
      URL,
      atob,
      setTimeout,
      clearTimeout,
      console,
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    for (const file of ["arc/harness-session.js", "arc/harness-inventory.js"]) {
      vm.runInContext(await readFile(join(ROOT, file), "utf8"), sandbox, { filename: file });
    }
    const manifest = JSON.parse(await readFile(join(ROOT, "manifest.json"), "utf8"));
    const snap = await sandbox.ArcBridge.inventory.collect(manifest.version, (label) => console.log("  · " + label));
    // Stable demo values: the simulator origin varies per run, the real page is localhost:4600.
    snap.source.origin = "http://localhost:4600";
    return JSON.parse(JSON.stringify(snap));
  } finally {
    server.close();
  }
}

async function arc(method, path, body) {
  const res = await fetch(ARC_URL + path, {
    method,
    headers: { accept: "application/json", "content-type": "application/json", "x-arc-bridge": "v1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* keep text */
  }
  if (!res.ok) throw new Error(method + " " + path + " → HTTP " + res.status + ": " + text.slice(0, 400));
  return data;
}

function printReport(report) {
  const s = report.summary;
  console.log("\nArc sync report for " + report.engagementName + " (" + report.accountId + ")");
  console.log(
    "  " + s.percentComplete + "% complete · done " + s.done + " · drift " + s.drift + " · missing " + s.missing +
      " (applyable " + s.applyable + ") · manual " + s.manual + " · needs answer " + s.needsAnswer +
      " · unplanned " + s.unplanned + " · pending answer " + (s.pendingAnswer || 0) + " · red flags " + s.redFlags +
      (s.blocked ? " · BLOCKED " + s.blocked : ""),
  );
  for (const area of report.areas) console.log("  [" + area.id + "] " + area.done + "/" + area.planned + " " + area.label);
  console.log("\n  Items not done:");
  for (const item of report.items.filter((i) => i.status !== "done")) {
    const delta = (item.delta || []).map((d) => d.field + ": agreed " + d.expected + ", account has " + d.actual).join("; ");
    const recipe = item.recipe ? " [recipe POST " + item.recipe.path + " " + JSON.stringify(item.recipe.query) + "]" : "";
    console.log("   - " + item.status.padEnd(12) + item.title + (delta ? " — " + delta : "") + recipe);
  }
  console.log("\n  Red flags:");
  for (const f of report.redFlags) console.log("   - " + f.severity.padEnd(7) + f.id + ": " + f.title);
  console.log("\n  Unplanned: " + report.unplanned.map((u) => u.kind + " " + u.identifier).join(", "));
  const pending = report.pendingAnswer || [];
  console.log("  Pending answer: " + pending.map((u) => u.kind + " " + u.identifier + " (waits on " + u.questionId + ")").join(", "));
  console.log("  Scan errors: " + report.scanErrors.map((e) => e.area + " " + e.status).join(", "));
}

async function main() {
  let snapshot;
  if (args.has("--capture")) {
    console.log("Capturing a snapshot from the simulator with the real extension inventory code…");
    snapshot = await captureSnapshot();
    await writeFile(SAMPLE, JSON.stringify(snapshot, null, 2) + "\n");
    console.log("Wrote " + SAMPLE);
  } else {
    snapshot = JSON.parse(await readFile(SAMPLE, "utf8"));
  }
  if (args.has("--no-post")) return;
  const ping = await arc("GET", "/api/bridge/v1/ping");
  console.log("Arc " + ping.version + " at " + ARC_URL + " · AI " + (ping.aiAvailable ? "available" : "off (rules fallback)"));
  await arc("POST", "/api/bridge/v1/engagements/" + encodeURIComponent(ENGAGEMENT) + "/link", {
    accountId: snapshot.account.id,
    accountName: snapshot.account.name,
    origin: snapshot.source.origin,
  });
  const { report } = await arc("POST", "/api/bridge/v1/reconcile", { engagementId: ENGAGEMENT, snapshot });
  printReport(report);
}

main().catch((e) => {
  console.error("selftest failed: " + ((e && e.message) || e));
  process.exit(1);
});
