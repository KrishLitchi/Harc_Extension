// Injected into a Google Meet tab when the user clicks "Capture Meet captions".
// Read-only: it watches the live-caption region and relays "speaker + text" to the Companion.
// Meet's markup is not a public contract, so this uses structure (an aria region with
// speaker-then-text blocks) rather than class names. If Meet changes, the Companion says so.
(function () {
  if (window.__hcCaptions) { window.__hcCaptions.start(); return; }
  var timer = null, obs = null, lastSeen = 0, sent = {};
  function region() {
    var q = document.querySelector('[role="region"][aria-label*="aption" i]') ||
      document.querySelector('div[jsname="dsyhDe"]') ||
      document.querySelector('[aria-live="polite"]');
    return q || null;
  }
  function blocks(r) {
    var out = [];
    Array.prototype.forEach.call(r.children, function (b) {
      var lines = (b.innerText || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
      if (lines.length >= 2) out.push({ speaker: lines[0], text: lines.slice(1).join(" ") });
      else if (lines.length === 1 && lines[0].length > 1) out.push({ speaker: "", text: lines[0] });
    });
    return out;
  }
  function scan() {
    var r = region();
    if (!r) return;
    var bs = blocks(r);
    if (bs.length) lastSeen = Date.now();
    bs.forEach(function (b) {
      var k = b.speaker + "|" + b.text;
      if (sent[b.speaker] === k) return;
      sent[b.speaker] = k;
      try { chrome.runtime.sendMessage({ type: "hc-caption", speaker: b.speaker, text: b.text }); } catch (e) { stop(); }
    });
  }
  function start() {
    stop(); sent = {};
    obs = new MutationObserver(function () { clearTimeout(timer); timer = setTimeout(scan, 350); });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    window.__hcStatus = setInterval(function () {
      try { chrome.runtime.sendMessage({ type: "hc-caption-status", found: !!region(), recent: Date.now() - lastSeen < 60000 }); } catch (e) { stop(); }
    }, 5000);
    scan();
  }
  function stop() {
    if (obs) obs.disconnect(); obs = null; clearTimeout(timer);
    if (window.__hcStatus) clearInterval(window.__hcStatus); window.__hcStatus = null;
  }
  try { chrome.runtime.onMessage.addListener(function (m) { if (m && m.type === "hc-caption-stop") stop(); }); } catch (e) {}
  window.__hcCaptions = { start: start, stop: stop };
  start();
})();
