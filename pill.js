// Small launcher on Harness pages: opens the Call Companion side panel, or runs Discover in it.
// It reads nothing from the page; Discover itself runs from the panel.
(function () {
  if (window.top !== window || document.getElementById("hc-pill")) return;
  if (!/\/account\/[A-Za-z0-9_-]{4,}/.test(location.pathname)) return;
  var hidden = false;
  try { hidden = sessionStorage.getItem("hc-pill-hide") === "1"; } catch (e) {}
  if (hidden) return;

  var wrap = document.createElement("div");
  wrap.id = "hc-pill";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", "Harness Call Companion");
  function btn(text, title, onClick, cls) {
    var b = document.createElement("button");
    b.type = "button"; b.textContent = text; b.title = title; if (cls) b.className = cls;
    b.addEventListener("click", onClick);
    wrap.appendChild(b);
    return b;
  }
  function open(tab) {
    try {
      chrome.runtime.sendMessage({ type: "hc-open", tab: tab }, function (r) {
        if (chrome.runtime.lastError || !r || !r.ok) flash("Open the Call Companion from the extension icon");
      });
    } catch (e) { flash("Reload the page: the extension was updated"); }
  }
  function flash(msg) {
    var t = document.createElement("div"); t.className = "hc-pill-msg"; t.textContent = msg;
    wrap.appendChild(t); setTimeout(function () { t.remove(); }, 3500);
  }
  btn("H", "Harness Call Companion", function () { open("agenda"); }, "hc-logo");
  btn("Discover", "Check this account against the engagement plan, Kantata and CIS", function () { open("discover"); });
  btn("Call", "Open the call companion", function () { open("agenda"); });
  btn("×", "Hide for this tab", function () { try { sessionStorage.setItem("hc-pill-hide", "1"); } catch (e) {} wrap.remove(); }, "hc-x");
  document.documentElement.appendChild(wrap);
})();
