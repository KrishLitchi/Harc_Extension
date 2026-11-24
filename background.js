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
chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (!req || req.type !== "ha-run") return;
  (async () => {
    const tabId = req.tabId;
    if (!tabId || !/^https?:\/\//.test(req.url || "")) {
      sendResponse({ ok: false, error: "Open a Harness tab first." });
      return;
    }
    try {
      await injectAdvisor(tabId);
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
