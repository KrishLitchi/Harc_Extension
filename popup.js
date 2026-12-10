// Harness Enterprise Advisor — popup controller.
// The popup is purely a branded launcher: it detects the active Harness tab, shows the
// connected account, and asks the background service worker to inject the advisor (the
// same MAIN-world injection the toolbar click used to do directly).

const $ = (id) => document.getElementById(id);
const DOCS_URL = 'https://github.com/harness/harness-advisor';

function parseAccount(url) {
  try {
    const u = new URL(url);
    if (!/harness\.io$|harness\./.test(u.hostname)) return null;
    const m = u.pathname.match(/\/account\/([^/]+)/);
    return { host: u.hostname, acct: m ? m[1] : null };
  } catch (e) {
    return null;
  }
}

function showError(msg) {
  const el = $('err');
  el.textContent = msg;
  el.classList.add('show');
}

async function init() {
  // Version from manifest.
  try { $('ver').textContent = 'v' + chrome.runtime.getManifest().version; } catch (e) {}

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const info = tab && tab.url ? parseAccount(tab.url) : null;
  const runBtn = $('run');
  const acctBox = $('acct');

  if (info) {
    acctBox.style.display = 'flex';
    const acctt = $('acctt');
    acctt.textContent = '';
    if (info.acct) {
      acctt.appendChild(document.createTextNode('Connected · '));
      const b = document.createElement('b');
      b.textContent = info.acct;
      acctt.appendChild(b);
    } else {
      acctt.appendChild(document.createTextNode('Connected · '));
      const b = document.createElement('b');
      b.textContent = info.host;
      acctt.appendChild(b);
    }
  } else {
    acctBox.style.display = 'flex';
    $('dot').classList.add('off');
    $('acctt').textContent = 'Open a Harness tab to run an audit';
    runBtn.disabled = true;
  }

  runBtn.addEventListener('click', async () => {
    if (!tab || !tab.id) return;
    runBtn.disabled = true;
    $('runlbl').textContent = 'Launching…';
    try {
      const res = await chrome.runtime.sendMessage({ type: 'ha-run', tabId: tab.id, url: tab.url });
      if (res && res.ok) {
        window.close();
      } else if (res && res.needsPermission) {
        chrome.runtime.openOptionsPage();
        window.close();
      } else {
        showError((res && res.error) || 'Could not launch on this tab.');
        runBtn.disabled = false;
        $('runlbl').textContent = 'Run audit on this tab';
      }
    } catch (e) {
      showError(String((e && e.message) || e));
      runBtn.disabled = false;
      $('runlbl').textContent = 'Run audit on this tab';
    }
  });

  $('docs').addEventListener('click', () => chrome.tabs.create({ url: DOCS_URL }));
  $('whatsnew').addEventListener('click', () => chrome.tabs.create({ url: DOCS_URL + '/blob/main/CHANGELOG.md' }));
  $('opts').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });
  const cmBtn = $('cm');
  if (!info || !info.acct) cmBtn.disabled = true;
  cmBtn.addEventListener('click', async () => {
    if (!tab || !tab.id) return;
    cmBtn.disabled = true;
    try {
      const res = await chrome.runtime.sendMessage({ type: 'ha-commitments', tabId: tab.id, url: tab.url });
      if (res && res.ok) {
        window.close();
      } else if (res && res.needsPermission) {
        chrome.runtime.openOptionsPage();
        window.close();
      } else {
        showError((res && res.error) || 'Could not open the commitments check on this tab.');
        cmBtn.disabled = false;
      }
    } catch (e) {
      showError(String((e && e.message) || e));
      cmBtn.disabled = false;
    }
  });

  // Call Companion side panel. sidePanel.open must run inside this click, before any await.
  const openPanel = (which) => {
    chrome.storage.local.set({ haPanelIntent: { tab: which, at: Date.now() } });
    if (chrome.sidePanel && tab) {
      chrome.sidePanel.open({ windowId: tab.windowId }).then(() => window.close(), () => {
        chrome.tabs.create({ url: chrome.runtime.getURL('companion.html?tab=' + which) });
      });
    } else {
      chrome.tabs.create({ url: chrome.runtime.getURL('companion.html?tab=' + which) });
    }
  };
  if (!info || !info.acct) $('disc').disabled = true;
  $('disc').addEventListener('click', () => openPanel('discover'));
  $('comp').addEventListener('click', () => openPanel('agenda'));
  $('guide').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('guide/architecture.html') }));
  initArc(tab);
}

// ---------------------------------------------------------------- Arc Sync launcher

function accountId(url) {
  const m = String(url || '').match(/\/account\/([^/#?]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function ago(iso) {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (!isFinite(s) || s < 0) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
}

function setArcLabel(text) {
  $('arclbl').textContent = text;
}

async function showLastSync(acct) {
  try {
    const c = await chrome.runtime.sendMessage({ type: 'arc-cached', accountId: acct });
    const e = c && c.entry;
    if (!e || !e.summary) return;
    const el = $('arclast');
    const b = document.createElement('b');
    b.textContent = (e.engagement && e.engagement.name) || 'engagement';
    const flags = e.summary.redFlags || 0;
    el.textContent = '';
    el.append('Last sync · ', b, ' · ' + e.summary.percentComplete + '% matches plan' +
      (flags ? ' · ' + flags + ' red flag' + (flags === 1 ? '' : 's') : '') + (ago(e.at) ? ' · ' + ago(e.at) : ''));
    el.style.display = 'block';
  } catch (err) { /* no cache yet */ }
}

async function showArcStatus() {
  let cfg = null;
  let ping = null;
  try { cfg = await chrome.runtime.sendMessage({ type: 'arc-config' }); } catch (e) {}
  try { ping = await chrome.runtime.sendMessage({ type: 'arc-ping' }); } catch (e) {}
  const gas = Boolean(cfg && cfg.url && ArcOrigin.isGas(cfg.url));
  const host = gas ? 'Apps Script ' + (/\/dev$/.test(cfg.url) ? '(stage)' : '(prod)') : cfg && cfg.url ? cfg.url.replace(/^https?:\/\//, '') : 'localhost:3000';
  const txt = $('arct');
  const b = document.createElement('b');
  txt.textContent = '';
  if (ping && ping.ok) {
    $('arcdot').classList.remove('off');
    b.textContent = host;
    txt.append('Arc connected · ', b);
    $('arcmeta').textContent = [ping.version ? 'v' + ping.version : '', ping.aiAvailable ? 'AI on' : ''].filter(Boolean).join(' · ');
  } else if (cfg && cfg.url && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(cfg.url)) {
    // A hosted Arc (https or Apps Script): there is nothing to start locally; show why it failed.
    $('arcdot').classList.add('off');
    b.textContent = host;
    txt.append('Arc offline · ', b);
    $('arcmeta').textContent = (ping && ping.error) || '';
  } else {
    $('arcdot').classList.add('off');
    b.textContent = 'aube run dev';
    txt.append('Arc offline · start it with ', b);
  }
}

// The configured Arc origin, read when the popup opens so the click handler can ask Chrome for
// host access synchronously (permissions.request needs the user gesture).
let arcOriginCfg = null;

async function loadArcOrigin() {
  try {
    const cfg = await chrome.runtime.sendMessage({ type: 'arc-config' });
    arcOriginCfg = cfg && cfg.url ? ArcOrigin.normalize(cfg.url) : null;
  } catch (e) {
    arcOriginCfg = null;
  }
  if (arcOriginCfg && !(await ArcOrigin.has(chrome.permissions, arcOriginCfg))) {
    setArcLabel('Grant access to Arc and open Arc Sync');
  }
}

function initArc(tab) {
  const btn = $('arcrun');
  const acct = tab && tab.url && parseAccount(tab.url) ? accountId(tab.url) : null;
  if (!acct) btn.disabled = true;
  btn.addEventListener('click', async () => {
    if (!tab || !tab.id) return;
    // First thing in the gesture: a remote https Arc needs its optional host permission.
    const access = arcOriginCfg ? ArcOrigin.request(chrome.permissions, arcOriginCfg) : Promise.resolve(true);
    btn.disabled = true;
    setArcLabel('Opening…');
    try {
      if (!(await access)) {
        showError('Chrome did not grant access to ' + arcOriginCfg + ' — Arc Sync cannot reach Arc.');
        btn.disabled = false;
        setArcLabel('Grant access to Arc and open Arc Sync');
        return;
      }
      const res = await chrome.runtime.sendMessage({ type: 'arc-run', tabId: tab.id, url: tab.url });
      if (res && res.ok) {
        window.close();
        return;
      }
      if (res && res.needsPermission) {
        chrome.runtime.openOptionsPage();
        window.close();
        return;
      }
      showError((res && res.error) || 'Could not open Arc Sync on this tab.');
    } catch (e) {
      showError(String((e && e.message) || e));
    }
    btn.disabled = false;
    setArcLabel('Open Arc Sync on this tab');
  });
  if (acct) showLastSync(acct);
  loadArcOrigin();
  showArcStatus();
}

init();
