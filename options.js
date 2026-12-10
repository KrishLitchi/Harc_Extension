// Options page: grant/revoke host permissions for self-managed Harness origins.

const $ = (id) => document.getElementById(id);
try {
  const v = chrome.runtime.getManifest().version;
  const el = $('ext-ver');
  if (el && v) el.textContent = 'v' + v;
} catch (e) {}
const setStatus = (msg, ok) => {
  const el = $("status");
  el.textContent = msg || "";
  el.className = "status " + (ok ? "ok" : "err");
};

function toOriginPattern(input) {
  let v = (input || "").trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) v = "https://" + v;
  let u;
  try { u = new URL(v); } catch (e) { return null; }
  if (u.protocol !== "https:") return null;
  return u.origin + "/*";
}

async function renderOrigins() {
  const list = $("origins");
  list.innerHTML = "";
  const perms = await chrome.permissions.getAll();
  const { arcUrl } = await chrome.storage.local.get(["arcUrl"]);
  const builtIn = new Set(["https://*.harness.io/*", "http://localhost/*", "http://127.0.0.1/*", (arcUrl || "") + "/*"].concat(arcUrl && ArcOrigin.isGas(arcUrl) ? ArcOrigin.patterns(arcUrl) : []));
  const origins = (perms.origins || []).filter((o) => !builtIn.has(o));
  if (!origins.length) {
    list.innerHTML = '<li style="font-family:inherit;color:#7B8794;border:0">No extra origins granted. All *.harness.io domains (incl. vanity URLs like mycompany.harness.io) are enabled by default.</li>';
    return;
  }
  origins.forEach((o) => {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = o;
    const btn = document.createElement("button");
    btn.textContent = "Remove";
    btn.addEventListener("click", async () => {
      await chrome.permissions.remove({ origins: [o] });
      renderOrigins();
    });
    li.appendChild(span);
    li.appendChild(btn);
    list.appendChild(li);
  });
}

$("grant").addEventListener("click", async () => {
  const pattern = toOriginPattern($("origin").value);
  if (!pattern) {
    setStatus("Enter a valid https origin, e.g. https://harness.mycompany.com", false);
    return;
  }
  try {
    const granted = await chrome.permissions.request({ origins: [pattern] });
    if (granted) {
      setStatus("Access granted for " + pattern, true);
      $("origin").value = "";
      renderOrigins();
    } else {
      setStatus("Permission was not granted.", false);
    }
  } catch (e) {
    setStatus("Failed: " + String((e && e.message) || e), false);
  }
});

$("refresh").addEventListener("click", renderOrigins);
renderOrigins();

const SCAN_MODULES = [
  { id: "inventory_pipelines", label: "Pipeline inventory" },
  { id: "delegates_connectors", label: "Delegates & connectors" },
  { id: "templates", label: "Template catalog" },
  { id: "yaml_deep", label: "YAML deep scan" },
  { id: "account_inventory", label: "Services / envs / infra" },
  { id: "execution_30d", label: "30-day executions" },
  { id: "failure_detail", label: "Failure root-cause detail" },
  { id: "enrichment", label: "Secrets & enrichment" },
  { id: "governance_rbac", label: "Access & RBAC" },
  { id: "license_modules", label: "License & module usage" }
];

const scanFull = $("scan-full");
const scanGrid = $("scan-mod-grid");
const scanStatus = $("scan-status");

function renderScanGrid(profile) {
  scanGrid.innerHTML = "";
  const ops = (profile && profile.ops) || {};
  SCAN_MODULES.forEach((m) => {
    const lab = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.dataset.id = m.id;
    cb.checked = profile?.preset !== "custom" || ops[m.id] !== false;
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(m.label));
    scanGrid.appendChild(lab);
  });
}

function readScanProfile() {
  if (scanFull.checked) return { preset: "full" };
  const ops = {};
  scanGrid.querySelectorAll("input[type=checkbox]").forEach((cb) => {
    ops[cb.dataset.id] = cb.checked;
  });
  return { preset: "custom", ops };
}

scanFull.addEventListener("change", () => {
  scanGrid.style.display = scanFull.checked ? "none" : "grid";
});

$("scan-save").addEventListener("click", async () => {
  const profile = readScanProfile();
  await chrome.storage.sync.set({ haScanProfile: profile });
  scanStatus.textContent = "Saved default scan profile.";
  scanStatus.className = "status ok";
});

chrome.storage.sync.get(["haScanProfile"]).then(({ haScanProfile }) => {
  const p = haScanProfile || { preset: "full" };
  scanFull.checked = p.preset !== "custom";
  scanGrid.style.display = scanFull.checked ? "none" : "grid";
  renderScanGrid(p);
});

// ---------------------------------------------------------------- Arc connection
// Arc (PS-Arc) runs locally by default. The background worker proxies the in-page Arc Sync
// panel's calls to this origin; a remote Arc must be https and needs a host permission grant.
// Arc on Google Apps Script keeps its full web app URL (…/exec or …/dev); Google sign-in replaces the token.

const ARC_DEFAULT = "http://localhost:3000";
const arcStatus = (msg, ok) => {
  const el = $("arc-status");
  el.textContent = msg || "";
  el.className = "status " + (ok ? "ok" : "err");
};

function arcOrigin(input) {
  let v = (input || "").trim();
  if (!v) return ARC_DEFAULT;
  if (!/^https?:\/\//i.test(v)) v = (/^script\.google\.com\//i.test(v) ? "https://" : "http://") + v;
  if (ArcOrigin.isGas(v)) return ArcOrigin.normalize(v);
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch (e) {
    return null;
  }
}

const isLocalArc = (origin) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

// The bridge token does not apply to Apps Script: hide it while the field holds a web app URL.
function syncTokenRow() {
  $("arc-token-row").style.display = ArcOrigin.isGas(arcOrigin($("arc-url").value)) ? "none" : "";
}
$("arc-url").addEventListener("input", syncTokenRow);

// Called straight from the Save / Test click handlers: the permission request must be the first
// async step so Chrome still sees the user gesture.
async function saveArc() {
  const origin = arcOrigin($("arc-url").value);
  if (!origin) {
    arcStatus("Enter a valid URL, e.g. http://localhost:3000", false);
    return false;
  }
  if (!isLocalArc(origin) && !origin.startsWith("https://")) {
    arcStatus("A remote Arc must use https.", false);
    return false;
  }
  if (!(await ArcOrigin.request(chrome.permissions, origin))) {
    arcStatus("Permission for " + origin + " was not granted.", false);
    return false;
  }
  const gas = ArcOrigin.isGas(origin);
  // Apps Script ignores the token (Google sign-in is the gate); keep the stored one for a later switch back.
  await chrome.storage.local.set(gas ? { arcUrl: origin } : { arcUrl: origin, arcToken: $("arc-token").value.trim() });
  $("arc-url").value = origin;
  syncTokenRow();
  arcStatus("Saved · " + origin + (gas ? " · Google Apps Script (signed-in harness.io Google account)" : ""), true);
  return true;
}

$("arc-save").addEventListener("click", () => {
  saveArc().catch((e) => arcStatus("Failed: " + String((e && e.message) || e), false));
});

$("arc-test").addEventListener("click", async () => {
  try {
    if (!(await saveArc())) return;
    arcStatus("Testing…", true);
    const res = await chrome.runtime.sendMessage({ type: "arc-ping" });
    if (res && res.ok) {
      const bits = ["Connected to Arc" + (res.version ? " v" + res.version : ""), res.aiAvailable ? "AI available" : "AI not configured (rules-only answers)"];
      if (res.authRequired) bits.push("auth on");
      arcStatus(bits.join(" · "), true);
    } else {
      arcStatus((res && res.error) || "Arc did not answer.", false);
    }
  } catch (e) {
    arcStatus("Failed: " + String((e && e.message) || e), false);
  }
});

chrome.storage.local.get(["arcUrl", "arcToken"]).then(async ({ arcUrl, arcToken }) => {
  $("arc-url").value = arcUrl || ARC_DEFAULT;
  $("arc-token").value = arcToken || "";
  syncTokenRow();
  // A remote Arc whose access was never granted (or was removed): say how to fix it.
  if (arcUrl && !(await ArcOrigin.has(chrome.permissions, arcUrl))) {
    arcStatus("Chrome has no access to " + ArcOrigin.normalize(arcUrl) + " yet — click Save to grant it.", false);
  }
});
