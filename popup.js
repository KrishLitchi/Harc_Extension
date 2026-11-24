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
}

init();
