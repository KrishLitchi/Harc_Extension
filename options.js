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
  const origins = (perms.origins || []).filter((o) => o !== "https://*.harness.io/*");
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
