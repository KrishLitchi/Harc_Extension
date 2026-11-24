// One-time microphone grant. Side panels cannot reliably show Chrome's permission prompt, so the
// prompt is raised from this ordinary extension tab; the grant then applies to the whole extension.
(function () {
  var msg = document.getElementById("msg");
  document.getElementById("go").addEventListener("click", function () {
    msg.textContent = "Waiting for Chrome's prompt…";
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      msg.textContent = "Microphone allowed. You can close this tab and press Listen in the Call Companion.";
    }, function (e) {
      msg.textContent = "Not allowed (" + (e && e.name || "error") + "). Click the lock or camera icon in the address bar, set Microphone to Allow, then try again.";
    });
  });
})();
