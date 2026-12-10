// Arc Bridge — in-page UI (Shadow DOM, isolated from Harness styles).
//
// Pure view: `render(state)` rebuilds the panel from state; every user action calls a
// handler supplied by arc-content.js. All text is set with textContent — names coming from
// Harness or Arc are never parsed as HTML.
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.ui) return;

  const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.root{font:13px/1.45 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased}
.panel{position:fixed;top:0;right:0;height:100vh;width:470px;max-width:100vw;background:#f6f8fb;display:flex;flex-direction:column;z-index:2147483000;border-left:1px solid #dfe4ec;box-shadow:-16px 0 40px rgba(15,23,42,.18);transform:translateX(0);transition:transform .18s ease}
.panel.hidden{transform:translateX(110%)}
.hd{background:linear-gradient(135deg,#0063F7 0%,#0A48C4 70%,#062f86 100%);color:#fff;padding:14px 16px 12px;flex:0 0 auto}
.hd-row{display:flex;align-items:center;gap:10px}
.logo{width:28px;height:28px;border-radius:8px;background:rgba(255,255,255,.16);display:grid;place-items:center;font-weight:800;font-size:13px;letter-spacing:.5px}
.ttl{font-weight:700;font-size:15px;letter-spacing:.2px}
.sub{opacity:.86;font-size:12px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp{flex:1}
.ib{appearance:none;border:0;background:rgba(255,255,255,.14);color:#fff;width:28px;height:28px;border-radius:7px;cursor:pointer;font-size:14px;display:grid;place-items:center}
.ib:hover{background:rgba(255,255,255,.26)}
.conn{display:flex;align-items:center;gap:6px;font-size:11.5px;margin-top:10px;opacity:.95}
.dot{width:8px;height:8px;border-radius:50%;background:#9aa6b8;flex:0 0 auto}
.dot.ok{background:#3ddc84;box-shadow:0 0 0 3px rgba(61,220,132,.25)}
.dot.bad{background:#ff6b6b;box-shadow:0 0 0 3px rgba(255,107,107,.25)}
.bd{flex:1 1 auto;overflow:auto;padding:14px 14px 28px}
.card{background:#fff;border:1px solid #e3e8f0;border-radius:12px;padding:14px;margin-bottom:12px}
.muted{color:#5b6677}
.small{font-size:11.5px}
.h2{font-weight:700;font-size:13.5px;margin:0 0 8px}
.btn{appearance:none;border:1px solid #cfd8e6;background:#fff;color:#0f172a;border-radius:8px;padding:7px 11px;font:600 12px/1 inherit;font-family:inherit;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.btn:hover{border-color:#0063F7;color:#0063F7}
.btn.pri{background:#0063F7;border-color:#0063F7;color:#fff}
.btn.pri:hover{background:#0A48C4;color:#fff}
.btn.warn{background:#fff7ed;border-color:#fdba74;color:#9a3412}
.btn[disabled]{opacity:.5;cursor:not-allowed}
.btn.sm{padding:5px 8px;font-size:11.5px}
.row{display:flex;align-items:center;gap:8px}
.wrap{flex-wrap:wrap}
.sum{display:flex;gap:14px;align-items:center}
.ring{flex:0 0 auto}
.ring text{font:700 17px Inter,-apple-system,sans-serif;fill:#0f172a}
.ring .lbl{font:600 8.5px Inter,-apple-system,sans-serif;fill:#5b6677;letter-spacing:.4px}
.counts{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;flex:1}
.cnt{border-radius:9px;padding:7px 8px;background:#f3f6fa;cursor:pointer;border:1px solid transparent}
.cnt:hover{border-color:#cfd8e6}
.cnt b{display:block;font-size:16px;line-height:1.1}
.cnt span{font-size:10.5px;color:#5b6677;font-weight:600;text-transform:uppercase;letter-spacing:.3px}
.c-done b{color:#0f8a48}.c-drift b{color:#b45309}.c-missing b{color:#0063F7}.c-manual b{color:#6d4bd8}.c-flags b{color:#d1293d}.c-un b{color:#475569}
.bar{height:6px;border-radius:6px;background:#e7ecf3;overflow:hidden}
.bar>i{display:block;height:100%;background:linear-gradient(90deg,#0063F7,#4f8dff)}
.tabs{display:flex;gap:4px;background:#e9eef5;border-radius:10px;padding:3px;margin:4px 0 12px}
.tab{flex:1;appearance:none;border:0;background:transparent;border-radius:8px;padding:6px 4px;font:600 11.5px inherit;font-family:inherit;color:#475569;cursor:pointer}
.tab.on{background:#fff;color:#0f172a;box-shadow:0 1px 2px rgba(15,23,42,.12)}
.area{background:#fff;border:1px solid #e3e8f0;border-radius:12px;margin-bottom:10px;overflow:hidden}
.area-hd{display:flex;align-items:center;gap:8px;padding:10px 12px;cursor:pointer;user-select:none}
.area-hd:hover{background:#f8fafc}
.area-t{font-weight:700;font-size:12.5px;flex:1}
.mini{width:70px}
.it{border-top:1px solid #eef2f7;padding:10px 12px}
.it-hd{display:flex;gap:8px;align-items:flex-start;cursor:pointer}
.it-t{font-weight:600;flex:1;min-width:0}
.it-src{font-size:11.5px;color:#5b6677;margin-top:2px}
.chip{font:700 10px/1 inherit;font-family:inherit;text-transform:uppercase;letter-spacing:.4px;border-radius:999px;padding:4px 7px;white-space:nowrap;flex:0 0 auto}
.s-done{background:#e6f6ed;color:#0f8a48}.s-drift{background:#fff4e0;color:#b45309}.s-missing{background:#e8f0ff;color:#0052cc}.s-manual{background:#f0ebff;color:#6d4bd8}.s-needs-answer{background:#eef1f5;color:#475569}
.sev-critical{background:#c0182d;color:#fff}.sev-high{background:#fdecee;color:#c0182d}.sev-medium{background:#fff4e0;color:#b45309}.sev-low{background:#eef1f5;color:#475569}
.det{margin-top:9px;display:grid;gap:8px}
.kv{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.box{border:1px solid #e6ebf2;border-radius:9px;padding:8px 9px;background:#fbfcfe;min-width:0}
.box h4{margin:0 0 5px;font-size:10.5px;text-transform:uppercase;letter-spacing:.4px;color:#5b6677}
.box dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:2px 8px;font-size:11.5px}
.box dt{color:#5b6677}
.box dd{margin:0;font-weight:600;word-break:break-word}
.delta{border-left:3px solid #f59e0b;background:#fffbeb;padding:6px 8px;border-radius:0 8px 8px 0;font-size:11.5px}
.bp{border-left:3px solid #0063F7;background:#f1f6ff;padding:6px 8px;border-radius:0 8px 8px 0;font-size:11.5px}
.bp.no{border-color:#d1293d;background:#fff1f2}
.hint{font-size:11.5px;color:#475569}
.acts{display:flex;gap:6px;flex-wrap:wrap}
.banner{border:1px solid #c0182d;background:#fff1f2;color:#7f1020;border-radius:12px;padding:10px 12px;margin-bottom:12px;display:grid;gap:4px}
.banner b{font-size:12.5px}
.recipe-note{border-left:3px solid #6d4bd8;background:#f6f3ff;padding:6px 8px;border-radius:0 8px 8px 0;font-size:11.5px}
.flag{border:1px solid #f6cdd2;background:#fff;border-radius:12px;padding:10px 12px;margin-bottom:8px}
.flag-t{font-weight:700}
.empty{text-align:center;padding:26px 10px;color:#5b6677}
.steps{list-style:none;margin:0;padding:0;display:grid;gap:7px}
.steps li{display:flex;gap:8px;align-items:center}
.spin{width:14px;height:14px;border:2px solid #cfd8e6;border-top-color:#0063F7;border-radius:50%;animation:sp .8s linear infinite;flex:0 0 auto}
@keyframes sp{to{transform:rotate(360deg)}}
.ok{color:#0f8a48;font-weight:800;width:14px;text-align:center}
.input{width:100%;border:1px solid #cfd8e6;border-radius:8px;padding:8px 10px;font:13px inherit;font-family:inherit;outline:none;background:#fff;color:#0f172a}
.input:focus{border-color:#0063F7;box-shadow:0 0 0 3px rgba(0,99,247,.15)}
.eng{display:flex;align-items:center;gap:10px;padding:10px;border:1px solid #e3e8f0;border-radius:10px;margin-top:8px;background:#fff;cursor:pointer}
.eng:hover{border-color:#0063F7}
.eng .nm{font-weight:700}
.log{font-size:11.5px;display:grid;gap:4px}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}
pre{margin:0;white-space:pre-wrap;word-break:break-word;background:#0b1220;color:#dbe7ff;border-radius:8px;padding:9px;max-height:220px;overflow:auto}
.ov{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:2147483600;display:grid;place-items:center;padding:16px}
.dlg{background:#fff;border-radius:14px;width:min(620px,100%);max-height:88vh;display:flex;flex-direction:column;box-shadow:0 24px 60px rgba(15,23,42,.35)}
.dlg-hd{padding:14px 16px;border-bottom:1px solid #eef2f7;font-weight:700;font-size:14px;display:flex;align-items:center;gap:8px}
.dlg-bd{padding:14px 16px;overflow:auto;display:grid;gap:10px}
.dlg-ft{padding:12px 16px;border-top:1px solid #eef2f7;display:flex;gap:8px;justify-content:flex-end;align-items:center}
textarea.out{width:100%;min-height:260px;border:1px solid #cfd8e6;border-radius:8px;padding:10px;font:12px/1.5 ui-monospace,Menlo,monospace;resize:vertical;color:#0f172a;background:#fbfcfe}
.toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#0f172a;color:#fff;padding:9px 14px;border-radius:10px;font-weight:600;z-index:2147483700;box-shadow:0 10px 30px rgba(15,23,42,.3)}
.toast.err{background:#b91c1c}
.pill{position:fixed;right:18px;bottom:18px;z-index:2147482000;display:flex;align-items:center;gap:9px;background:#0b1b3a;color:#fff;border-radius:999px;padding:7px 12px 7px 8px;cursor:pointer;box-shadow:0 10px 28px rgba(11,27,58,.35);font-weight:600;font-size:12px;border:1px solid rgba(255,255,255,.12)}
.pill:hover{background:#0f2a5c}
.pill .x{opacity:.6;margin-left:2px;padding:0 2px}
.pill .x:hover{opacity:1}
.ai{white-space:pre-wrap;font-size:12.5px;line-height:1.55}
`;

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    const p = props || {};
    Object.keys(p).forEach((k) => {
      const v = p[k];
      if (v === undefined || v === null || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = String(v);
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "style") el.setAttribute("style", v);
      else el.setAttribute(k, v === true ? "" : String(v));
    });
    kids.flat(Infinity).forEach((c) => {
      if (c === undefined || c === null || c === false) return;
      el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return el;
  }

  const SVGNS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach((k) => el.setAttribute(k, String(attrs[k])));
    kids.forEach((c) => c && el.appendChild(typeof c === "string" ? document.createTextNode(c) : c));
    return el;
  }

  function ring(pct, size, label) {
    const r = size / 2 - 6;
    const c = 2 * Math.PI * r;
    const p = Math.max(0, Math.min(100, Math.round(pct || 0)));
    const color = p >= 85 ? "#12a150" : p >= 50 ? "#0063F7" : "#f59e0b";
    const g = svg(
      "svg",
      { width: size, height: size, viewBox: "0 0 " + size + " " + size, class: "ring" },
      svg("circle", { cx: size / 2, cy: size / 2, r, fill: "none", stroke: "#e7ecf3", "stroke-width": 8 }),
      svg("circle", {
        cx: size / 2,
        cy: size / 2,
        r,
        fill: "none",
        stroke: color,
        "stroke-width": 8,
        "stroke-linecap": "round",
        "stroke-dasharray": (c * p) / 100 + " " + c,
        transform: "rotate(-90 " + size / 2 + " " + size / 2 + ")",
      }),
    );
    if (label !== false) {
      g.appendChild(svg("text", { x: "50%", y: "49%", "text-anchor": "middle", "dominant-baseline": "middle" }, p + "%"));
      g.appendChild(svg("text", { x: "50%", y: "68%", "text-anchor": "middle", class: "lbl" }, label || "MATCHES ARC"));
    }
    return g;
  }

  const STATUS_LABEL = {
    done: "Done",
    drift: "Delta",
    missing: "To do",
    manual: "Manual",
    "needs-answer": "Needs answer",
  };
  const STATUS_HELP = {
    done: "Configured in the account exactly as Arc says.",
    drift: "Exists in the account, but differs from what Arc recorded.",
    missing: "Arc planned this, the account does not have it yet.",
    manual: "Needs a human (credentials, network, customer action).",
    "needs-answer": "Arc has no answer yet — finish the discovery question first.",
  };

  function fmtVal(v) {
    if (v === undefined || v === null || v === "") return "—";
    if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (typeof v === "object") return JSON.stringify(v);
    return String(v);
  }

  function kvBox(title, obj) {
    const entries = obj && typeof obj === "object" ? Object.keys(obj).map((k) => [k, obj[k]]) : [];
    return h(
      "div",
      { class: "box" },
      h("h4", { text: title }),
      entries.length
        ? h("dl", null, entries.map(([k, v]) => [h("dt", { text: k }), h("dd", { text: fmtVal(v) })]))
        : h("div", { class: "muted small", text: obj === null ? "Not found in the account" : "—" }),
    );
  }

  function mount(handlers) {
    const existing = document.getElementById("arc-bridge-host");
    if (existing) existing.remove();
    const host = document.createElement("div");
    host.id = "arc-bridge-host";
    host.style.all = "initial";
    const shadow = host.attachShadow({ mode: "closed" });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch (e) {
      const st = document.createElement("style");
      st.textContent = CSS;
      shadow.appendChild(st);
    }
    const root = h("div", { class: "root" });
    shadow.appendChild(root);
    document.documentElement.appendChild(host);

    const H = handlers;
    let panel = null;
    let pill = null;

    function header(state) {
      const eng = state.engagement;
      const acct = state.account || {};
      return h(
        "div",
        { class: "hd" },
        h(
          "div",
          { class: "hd-row" },
          h("div", { class: "logo", text: "ARC" }),
          h(
            "div",
            { style: "min-width:0;flex:1" },
            h("div", { class: "ttl", text: eng ? eng.name : "Arc Sync" }),
            h("div", {
              class: "sub",
              text: (acct.name ? acct.name + " · " : "") + (acct.id ? "Account " + acct.id : "Open a Harness account page"),
            }),
          ),
          state.phase === "report" ? h("button", { class: "ib", title: "Re-scan account", onclick: H.onRescan, text: "↻" }) : null,
          h("button", { class: "ib", title: "Arc connection settings", onclick: H.onSettings, text: "⚙" }),
          h("button", { class: "ib", title: "Close", onclick: H.onClose, text: "✕" }),
        ),
        h(
          "div",
          { class: "conn" },
          h("span", { class: "dot " + (state.arc.connected ? "ok" : state.arc.checked ? "bad" : "") }),
          h("span", {
            text: state.arc.connected
              ? "Connected to Arc · " + state.arc.url.replace(/^https?:\/\//, "") + (state.arc.ai ? " · AI on" : "")
              : state.arc.checked
                ? "Arc not reachable at " + state.arc.url
                : "Connecting to Arc…",
          }),
          h("span", { class: "sp" }),
          eng && state.arc.connected ? h("button", { class: "btn sm", onclick: H.onOpenArc, text: "Open in Arc ↗" }) : null,
        ),
      );
    }

    function viewConnecting() {
      return h("div", { class: "card" }, h("div", { class: "row" }, h("span", { class: "spin" }), h("span", { text: "Connecting to Arc…" })));
    }

    function viewOffline(state) {
      return h(
        "div",
        { class: "card" },
        h("div", { class: "h2", text: /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(state.arc.url) ? "Arc is not running" : "Arc is not reachable" }),
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(state.arc.url)
          ? [h("p", { class: "muted", text: "The extension talks to your local Arc. Start it, then retry:" }), h("pre", { text: "cd PSArc\naube run dev" })]
          : h("p", { class: "muted", text: "Check the Arc URL and your sign-in (Apps Script needs your harness.io Google account in this Chrome profile), then retry." }),
        h("p", { class: "small muted", text: "Arc URL: " + state.arc.url + (state.error ? " — " + state.error : "") }),
        h("div", { class: "acts" }, h("button", { class: "btn pri", onclick: H.onRetry, text: "Retry" }), h("button", { class: "btn", onclick: H.onSettings, text: "Change Arc URL" })),
      );
    }

    function viewLink(state) {
      const q = (state.search || "").toLowerCase();
      const list = (state.engagements || []).filter(
        (e) => !q || (e.name + " " + (e.customerName || "") + " " + (e.id || "")).toLowerCase().includes(q),
      );
      const input = h("input", {
        class: "input",
        placeholder: "Search engagements by customer…",
        value: state.search || "",
        oninput: (ev) => H.onSearch(ev.target.value),
      });
      setTimeout(() => input.focus(), 0);
      return h(
        "div",
        null,
        h(
          "div",
          { class: "card" },
          h("div", { class: "h2", text: "Link this Harness account to an Arc engagement" }),
          h("p", { class: "muted small", text: "Do this once per account. Arc remembers the link, so every IE on the engagement sees the same status." }),
          input,
          list.length
            ? list.map((e) =>
                h(
                  "div",
                  { class: "eng", onclick: () => H.onLink(e.id) },
                  ring(e.lastSync ? e.lastSync.percentComplete : 0, 40, false),
                  h(
                    "div",
                    { style: "flex:1;min-width:0" },
                    h("div", { class: "nm", text: e.name }),
                    h("div", {
                      class: "small muted",
                      text:
                        (e.customerName || "") +
                        (e.lastSync ? " · " + e.lastSync.percentComplete + "% in place" : " · not synced yet") +
                        (e.stage ? " · " + e.stage : "") +
                        (e.linkedAccountId ? " · linked to " + e.linkedAccountId : ""),
                    }),
                  ),
                  h("span", { class: "btn sm pri", text: "Link" }),
                ),
              )
            : h("div", { class: "empty", text: state.engagements && state.engagements.length ? "No match." : "No engagements in Arc yet — create one in Arc first." }),
        ),
      );
    }

    function viewScanning(state) {
      return h(
        "div",
        { class: "card" },
        h("div", { class: "h2", text: "Reading the account with your Harness session" }),
        h("p", { class: "small muted", text: "Read-only. Nothing is changed. No API key needed — the extension uses the session you are already signed in with." }),
        h(
          "ul",
          { class: "steps" },
          (state.progress || []).map((s) =>
            h("li", null, s.done ? h("span", { class: "ok", text: "✓" }) : h("span", { class: "spin" }), h("span", { class: s.done ? "muted" : "", text: s.label })),
          ),
        ),
      );
    }

    // account-sync 4.1: a wrong-account report disables every apply control.
    const blockingFlag = (state) => (NS.apply && state.report ? NS.apply.blockingFlag(state.report) : null);

    function wrongAccountBanner(flag) {
      return h(
        "div",
        { class: "banner", role: "alert" },
        h("b", { text: "Apply is disabled: " + (flag.title || "this is not the linked Harness account") }),
        flag.detail ? h("div", { text: flag.detail }) : null,
        flag.recommendation ? h("div", { class: "small", text: flag.recommendation }) : null,
      );
    }

    function summaryCard(state) {
      const r = state.report;
      const s = r.summary;
      const locked = blockingFlag(state) !== null;
      const cnt = (cls, n, label, filter) =>
        h("div", { class: "cnt " + cls, onclick: () => H.onFilter(filter), title: "Show " + label.toLowerCase() }, h("b", { text: n }), h("span", { text: label }));
      const applyable = locked ? 0 : (r.items || []).filter((i) => i.applyable && i.status === "missing").length;
      return h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "sum" },
          ring(s.percentComplete, 104),
          h(
            "div",
            { class: "counts" },
            cnt("c-done", s.done, "Done", "done"),
            cnt("c-drift", s.drift, "Deltas", "drift"),
            cnt("c-missing", s.missing, "To do", "todo"),
            cnt("c-manual", s.manual, "Manual", "todo"),
            cnt("c-flags", s.redFlags, "Red flags", "flags"),
            cnt("c-un", s.unplanned, "Not in Arc", "unplanned"),
          ),
        ),
        h(
          "div",
          { style: "margin-top:12px" },
          h("div", { class: "row small", style: "justify-content:space-between;margin-bottom:4px" }, h("span", { class: "muted", text: "Arc discovery answered" }), h("b", { text: Math.round((s.arcCompleteness || 0) * 100) + "%" })),
          h("div", { class: "bar" }, h("i", { style: "width:" + Math.round((s.arcCompleteness || 0) * 100) + "%" })),
          s.needsAnswer
            ? h("div", { class: "small muted", style: "margin-top:5px", text: s.needsAnswer + " planned item(s) wait on unanswered Arc questions." })
            : null,
        ),
        h(
          "div",
          { class: "acts", style: "margin-top:12px" },
          h("button", { class: "btn pri", disabled: !applyable || state.busy, onclick: H.onApplyAll, text: "⚡ Apply all safe (" + applyable + ")" }),
          h("button", { class: "btn", disabled: state.busy, onclick: () => H.onStatus("slack"), text: "Status update" }),
          h("button", { class: "btn", disabled: state.busy, onclick: () => H.onAdvise({ kind: "summary" }), text: "Ask Arc AI" }),
        ),
        r.scanErrors && r.scanErrors.length
          ? h("div", { class: "small muted", style: "margin-top:8px", text: "Some areas could not be read with your permissions: " + r.scanErrors.map((e) => e.area).slice(0, 6).join(", ") + (r.scanErrors.length > 6 ? "…" : "") })
          : null,
      );
    }

    function tabs(state) {
      const s = state.report.summary;
      const t = (id, label) => h("button", { class: "tab" + (state.filter === id ? " on" : ""), onclick: () => H.onFilter(id), text: label });
      return h(
        "div",
        { class: "tabs" },
        t("todo", "To do " + (s.missing + s.manual + s.needsAnswer)),
        t("drift", "Deltas " + s.drift),
        t("flags", "Red flags " + s.redFlags),
        t("done", "Done " + s.done),
        t("all", "All"),
      );
    }

    function itemMatches(item, f) {
      if (f === "all") return true;
      if (f === "todo") return item.status === "missing" || item.status === "manual" || item.status === "needs-answer";
      if (f === "drift") return item.status === "drift";
      if (f === "done") return item.status === "done";
      return false;
    }

    function itemView(state, item) {
      const open = state.expanded.has(item.id);
      const kids = [
        h(
          "div",
          { class: "it-hd", onclick: () => H.onToggle(item.id) },
          h("span", { class: "chip s-" + item.status, title: STATUS_HELP[item.status] || "", text: STATUS_LABEL[item.status] || item.status }),
          h(
            "div",
            { class: "it-t" },
            h("div", { text: item.title }),
            item.source && item.source.label ? h("div", { class: "it-src", text: "Arc: " + item.source.label + (item.source.answer ? " → " + fmtVal(item.source.answer) : "") }) : null,
          ),
          item.bestPractice ? h("span", { class: "chip " + (item.bestPractice.verdict === "no" ? "sev-high" : "s-done"), title: item.bestPractice.note || "", text: item.bestPractice.verdict === "no" ? "Not best practice" : "Best practice" }) : null,
        ),
      ];
      if (open) {
        const det = h("div", { class: "det" });
        det.appendChild(h("div", { class: "kv" }, kvBox("Arc says", item.desired), kvBox("Account has", item.observed)));
        (item.delta || []).forEach((d) =>
          det.appendChild(h("div", { class: "delta" }, h("b", { text: d.field + ": " }), "Arc says ", h("b", { text: fmtVal(d.expected) }), ", account has ", h("b", { text: fmtVal(d.actual) }))),
        );
        if (item.bestPractice && item.bestPractice.note) {
          det.appendChild(
            h("div", { class: "bp" + (item.bestPractice.verdict === "no" ? " no" : "") }, h("b", { text: item.bestPractice.verdict === "no" ? "Reference architecture: No. " : "Reference architecture: Yes. " }), item.bestPractice.note),
          );
        }
        if (item.manualHint) det.appendChild(h("div", { class: "hint", text: "How: " + item.manualHint }));
        det.appendChild(
          h(
            "div",
            { class: "acts" },
            item.applyable && item.status === "missing" && blockingFlag(state) === null
              ? h("button", { class: "btn pri sm", disabled: state.busy, onclick: () => H.onApply([item]), text: "⚡ Do it in Harness" })
              : null,
            h("button", { class: "btn sm", disabled: state.busy, onclick: () => H.onAdvise({ kind: "item", item }), text: "Why? (Arc AI)" }),
            item.deepLink ? h("button", { class: "btn sm", onclick: () => H.onOpenLink(item.deepLink), text: "Open in Harness ↗" }) : null,
            item.source && item.source.questionId ? h("button", { class: "btn sm", onclick: () => H.onOpenArc(item.source), text: "Edit answer in Arc ↗" }) : null,
          ),
        );
        kids.push(det);
      }
      return h("div", { class: "it" }, kids);
    }

    function areasView(state) {
      const r = state.report;
      const out = [];
      (r.areas || []).forEach((a) => {
        const items = r.items.filter((i) => i.area === a.id && itemMatches(i, state.filter));
        if (!items.length) return;
        const pct = a.planned ? Math.round((a.done / a.planned) * 100) : 100;
        const collapsed = state.collapsed.has(a.id);
        out.push(
          h(
            "div",
            { class: "area" },
            h(
              "div",
              { class: "area-hd", onclick: () => H.onCollapse(a.id) },
              h("span", { text: collapsed ? "▸" : "▾", class: "muted" }),
              h("span", { class: "area-t", text: a.label }),
              h("span", { class: "small muted", text: a.done + "/" + a.planned }),
              h("div", { class: "bar mini" }, h("i", { style: "width:" + pct + "%" })),
            ),
            collapsed ? null : items.map((i) => itemView(state, i)),
          ),
        );
      });
      return out.length ? out : [h("div", { class: "card empty", text: state.filter === "todo" ? "Nothing left to do — the account matches Arc. 🎉" : "Nothing here." })];
    }

    function flagsView(state) {
      const flags = state.report.redFlags || [];
      if (!flags.length) return [h("div", { class: "card empty", text: "No red flags against the reference architecture." })];
      return flags.map((f) =>
        h(
          "div",
          { class: "flag" },
          h("div", { class: "row" }, h("span", { class: "chip sev-" + f.severity, text: f.severity }), h("span", { class: "flag-t", text: f.title })),
          h("div", { class: "small", style: "margin-top:6px", text: f.detail }),
          f.recommendation ? h("div", { class: "bp", style: "margin-top:6px" }, h("b", { text: "Recommendation: " }), f.recommendation) : null,
          h("div", { class: "acts", style: "margin-top:8px" }, h("button", { class: "btn sm", disabled: state.busy, onclick: () => H.onAdvise({ kind: "flag", flag: f }), text: "Why? (Arc AI)" }), f.deepLink ? h("button", { class: "btn sm", onclick: () => H.onOpenLink(f.deepLink), text: "Open in Harness ↗" }) : null),
        ),
      );
    }

    const resourceRow = (u, note) =>
      h("div", { class: "row", style: "padding:5px 0;border-top:1px solid #eef2f7" }, h("span", { class: "chip s-needs-answer", text: u.kind }), h("span", { style: "flex:1", text: u.name || u.identifier }), h("span", { class: "small muted", text: note }));

    // account-sync 2.5: report.pendingAnswer rows wait on an unanswered Arc question, so they are not "not in Arc".
    function unplannedView(state) {
      const un = state.report.unplanned || [];
      const pending = state.report.pendingAnswer || [];
      if (!un.length && !pending.length) return [h("div", { class: "card empty", text: "Everything in the account is accounted for in Arc." })];
      return [
        un.length
          ? h(
              "div",
              { class: "card" },
              h("div", { class: "h2", text: "In the account but not in Arc" }),
              h("p", { class: "small muted", text: "Either Arc's answers are out of date, or these were created outside the plan. Capture them in Arc or clean them up." }),
              un.map((u) => resourceRow(u, u.scopeLabel || "")),
            )
          : null,
        pending.length
          ? h(
              "div",
              { class: "card", "data-testid": "arc-pending-answer" },
              h("div", { class: "h2", text: "Waiting on an Arc answer (" + pending.length + ")" }),
              h("p", { class: "small muted", text: "Arc will plan these once the named discovery question is answered." }),
              pending.map((u) => resourceRow(u, (u.scopeLabel ? u.scopeLabel + " · " : "") + "waits on " + u.questionId)),
            )
          : null,
      ].filter(Boolean);
    }

    function logView(state) {
      if (!state.log || !state.log.length) return null;
      return h(
        "div",
        { class: "card" },
        h("div", { class: "h2", text: "Activity (also saved to Arc)" }),
        h(
          "div",
          { class: "log" },
          state.log.slice(0, 12).map((l) => h("div", null, h("span", { class: "muted mono", text: l.at.slice(11, 19) + " " }), h("b", { text: l.outcome === "failed" ? "✗ " : "✓ " }), l.title + (l.detail ? " — " + l.detail : ""))),
        ),
      );
    }

    function viewReport(state) {
      const flag = blockingFlag(state);
      const sync = NS.uiSync ? NS.uiSync.cards(state, H, { h, ring }) : [];
      const kids = [flag ? wrongAccountBanner(flag) : null, summaryCard(state), ...sync, tabs(state)];
      if (state.filter === "flags") kids.push(...flagsView(state));
      else if (state.filter === "unplanned") kids.push(...unplannedView(state));
      else kids.push(...areasView(state));
      if (state.filter === "todo" && state.report.redFlags && state.report.redFlags.length) {
        kids.push(h("div", { class: "small muted", style: "text-align:center;margin:8px 0", text: state.report.redFlags.length + " red flag(s) — see the Red flags tab." }));
      }
      kids.push(logView(state));
      kids.push(h("div", { class: "small muted", style: "text-align:center;margin-top:10px", text: "Scanned " + new Date(state.report.snapshotAt || state.report.generatedAt).toLocaleString() + " · " + (state.report.summary.planned || 0) + " planned items" }));
      return kids;
    }

    function viewError(state) {
      return h("div", { class: "card" }, h("div", { class: "h2", text: "Something went wrong" }), h("p", { class: "muted", text: state.error || "Unknown error" }), h("button", { class: "btn pri", onclick: H.onRetry, text: "Retry" }));
    }

    function render(state) {
      const prevScroll = panel ? (panel.querySelector(".bd") || {}).scrollTop || 0 : 0;
      const body = h("div", { class: "bd" });
      const phase = state.phase;
      const views = {
        connecting: viewConnecting,
        offline: viewOffline,
        link: viewLink,
        scanning: viewScanning,
        report: viewReport,
        error: viewError,
      };
      const v = (views[phase] || viewError)(state);
      (Array.isArray(v) ? v : [v]).forEach((n) => n && body.appendChild(n));
      const next = h("div", { class: "panel" + (state.open ? "" : " hidden") }, header(state), body);
      if (panel) root.replaceChild(next, panel);
      else root.appendChild(next);
      panel = next;
      body.scrollTop = prevScroll;
      renderPill(state);
    }

    function renderPill(state) {
      if (pill) {
        pill.remove();
        pill = null;
      }
      if (state.open || state.pillDismissed || !state.pill) return;
      const p = state.pill;
      pill = h(
        "div",
        { class: "pill", onclick: H.onOpen, title: "Open Arc Sync" },
        p.percentComplete !== null && p.percentComplete !== undefined ? ring(p.percentComplete, 30, false) : h("span", { class: "dot " + (p.connected ? "ok" : "bad") }),
        h("span", { text: p.text }),
        h("span", {
          class: "x",
          title: "Hide",
          text: "✕",
          onclick: (ev) => {
            ev.stopPropagation();
            H.onDismissPill();
          },
        }),
      );
      root.appendChild(pill);
    }

    function dialog(title, bodyNodes, actions) {
      return new Promise((resolve) => {
        const close = (v) => {
          ov.remove();
          resolve(v);
        };
        const ov = h(
          "div",
          { class: "ov", onclick: (ev) => ev.target === ov && close(null) },
          h(
            "div",
            { class: "dlg", role: "dialog" },
            h("div", { class: "dlg-hd" }, h("span", { style: "flex:1", text: title }), h("button", { class: "btn sm", onclick: () => close(null), text: "✕" })),
            h("div", { class: "dlg-bd" }, bodyNodes),
            h("div", { class: "dlg-ft" }, actions.map((a) => h("button", { class: "btn" + (a.primary ? " pri" : ""), onclick: () => (a.onClick ? a.onClick(close) : close(a.value)), text: a.label }))),
          ),
        );
        root.appendChild(ov);
      });
    }

    function confirmApply(entries) {
      const ack = h("input", { type: "checkbox", id: "arc-ack" });
      const go = { label: "Create " + entries.length + " item" + (entries.length === 1 ? "" : "s") + " in Harness", primary: true, onClick: (close) => (ack.checked ? close(true) : toast("Tick the review box first", true)) };
      const nodes = [
        h("p", { class: "small muted", text: "These exact create requests will be sent to this Harness account with your own session. Nothing is updated or deleted. Every result is logged to Arc." }),
        entries.map((e) =>
          h(
            "div",
            { class: "box" },
            h("div", { class: "row" }, h("b", { style: "flex:1", text: e.title }), h("span", { class: "chip s-missing", text: e.req.label })),
            e.req.description ? h("div", { class: "recipe-note", style: "margin-top:6px", text: e.req.description }) : null,
            h("div", { class: "mono", style: "margin:6px 0", text: e.req.method + " " + e.req.path + (Object.keys(e.req.query).length ? "?" + new URLSearchParams(e.req.query).toString() : "") }),
            h("pre", { text: typeof e.req.body === "string" ? e.req.body : JSON.stringify(e.req.body, null, 2) }),
          ),
        ),
        h("label", { class: "row small" }, ack, h("span", { text: "I reviewed these requests and the customer agreed to this design in Arc." })),
      ];
      return dialog("Confirm changes in Harness", nodes, [{ label: "Cancel", value: false }, go]);
    }

    function confirmText(title, message, okLabel) {
      return dialog(title, [h("p", { text: message })], [
        { label: "Cancel", value: false },
        { label: okLabel || "OK", primary: true, value: true },
      ]).then((v) => v === true);
    }

    function showText(title, text, extra) {
      const ta = h("textarea", { class: "out", readonly: true });
      ta.value = text;
      const actions = [
        {
          label: "Copy",
          primary: true,
          onClick: () => {
            ta.select();
            navigator.clipboard.writeText(text).then(
              () => toast("Copied"),
              () => {
                document.execCommand("copy");
                toast("Copied");
              },
            );
          },
        },
        { label: "Close", value: null },
      ];
      return dialog(title, [extra || null, ta], actions);
    }

    function statusDialog(initial, load) {
      const formats = [
        ["slack", "Slack"],
        ["kantata", "Kantata"],
        ["markdown", "IDD / Markdown"],
      ];
      const ta = h("textarea", { class: "out", readonly: true });
      let current = initial;
      const seg = h("div", { class: "tabs" });
      const refresh = async () => {
        seg.replaceChildren(...formats.map(([id, label]) => h("button", { class: "tab" + (current === id ? " on" : ""), onclick: () => ((current = id), refresh()), text: label })));
        ta.value = "Generating…";
        try {
          ta.value = await load(current);
        } catch (e) {
          ta.value = "Could not generate: " + (e.message || e);
        }
      };
      refresh();
      return dialog("Status update — generated by Arc from the live account", [h("p", { class: "small muted", text: "Paste into the customer Slack channel or the Kantata project status. Numbers come from this scan." }), seg, ta], [
        {
          label: "Copy",
          primary: true,
          onClick: () => navigator.clipboard.writeText(ta.value).then(() => toast("Copied — paste it into " + (current === "kantata" ? "Kantata" : current === "slack" ? "Slack" : "the IDD"))),
        },
        { label: "Close", value: null },
      ]);
    }

    function adviceDialog(title, loader) {
      const out = h("div", { class: "ai", text: "Thinking…" });
      const meta = h("div", { class: "small muted" });
      loader().then(
        (r) => {
          out.textContent = r.answer || "(no answer)";
          meta.textContent = r.source === "ai" ? "Answered by Arc AI using the engagement's discovery answers and the Harness reference architecture." : "Answered from the Harness reference architecture rules (Arc AI not configured).";
        },
        (e) => {
          out.textContent = "Could not get advice: " + (e.message || e);
        },
      );
      return dialog(title, [out, meta], [{ label: "Close", value: null, primary: true }]);
    }

    function toast(msg, isErr) {
      const t = h("div", { class: "toast" + (isErr ? " err" : ""), text: msg });
      root.appendChild(t);
      setTimeout(() => t.remove(), 2600);
    }

    function destroy() {
      host.remove();
    }

    return { render, confirmApply, confirmText, showText, statusDialog, adviceDialog, toast, destroy };
  }

  NS.ui = { mount };
})();
