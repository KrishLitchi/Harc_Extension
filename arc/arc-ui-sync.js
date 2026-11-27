// Arc Bridge — "Update Arc" and advisor audit cards for the in-page panel (ISOLATED world).
//
// Rendered under the summary card of the report view. "Update Arc" lists what the scanned
// account proves about the Arc discovery answers (mark an answer done, add a resource the
// account holds to a table answer); the IE picks which to write and Arc fills and confirms
// them, flagged for review. The audit card shows the Enterprise Advisor score Arc now holds.
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.uiSync) return;

  const KIND = { confirm: "Mark done", "add-row": "Add row" };

  function updateArcCard(state, H, kit) {
    const h = kit.h;
    const wb = state.writeback;
    if (!wb) return null;
    const proposals = wb.proposals || [];
    const chosen = proposals.filter((p) => wb.selected.has(p.id)).length;
    const busy = state.busy === "writeback";
    const head = h(
      "div",
      { class: "row", style: "justify-content:space-between;margin-bottom:6px" },
      h("div", { class: "h2", style: "margin:0", text: "Update Arc from this account" }),
      proposals.length
        ? h(
            "div",
            { class: "row" },
            h("button", { class: "btn sm", onclick: () => H.onWbAll(chosen < proposals.length), text: chosen < proposals.length ? "Select all" : "Clear" }),
            h("button", { class: "btn sm pri", disabled: busy || chosen === 0, onclick: () => H.onWbApply(), text: busy ? "Updating…" : "Update Arc (" + chosen + ")" }),
          )
        : null,
    );
    const notes = [];
    if (wb.result) {
      notes.push(h("div", { class: "bp", text: "Updated " + wb.result.applied + " answer change(s) in Arc discovery, flagged for review by Arc Sync." + (wb.result.skipped ? " " + wb.result.skipped + " skipped (no longer proposed)." : "") }));
    }
    if (wb.error) notes.push(h("div", { class: "bp no", text: wb.error }));
    if (wb.blocked === "wrong-account") notes.push(h("div", { class: "muted small", text: "This account is not the one linked to the engagement, so nothing is written to Arc." }));
    else if (!proposals.length) notes.push(h("div", { class: "muted small", text: "Arc discovery already matches what this account shows." }));
    const rows = proposals.map((p) =>
      h(
        "label",
        { class: "it", style: "display:flex;gap:8px;align-items:flex-start;cursor:pointer;padding:8px 2px" },
        h("input", { type: "checkbox", checked: wb.selected.has(p.id), onchange: () => H.onWbToggle(p.id), style: "margin-top:2px" }),
        h(
          "div",
          { style: "flex:1;min-width:0" },
          h("div", { class: "row" }, h("span", { class: "chip " + (p.kind === "confirm" ? "s-done" : "s-missing"), text: KIND[p.kind] || p.kind }), h("span", { class: "it-t", text: p.title })),
          h("div", { class: "it-src", text: [String(p.module).toUpperCase(), p.questionLabel, p.detail].filter(Boolean).join(" · ") }),
        ),
      ),
    );
    return h(
      "div",
      { class: "card" },
      head,
      h("p", { class: "small muted", style: "margin:0 0 6px", text: "Fills the discovery answers this scan proves and marks them done in Arc. Every change is logged and flagged for review." }),
      notes,
      rows,
    );
  }

  function auditCard(state, H, kit) {
    const h = kit.h;
    const a = state.audit;
    if (!a) {
      return h(
        "div",
        { class: "card small muted" },
        h("div", { class: "h2", text: "Enterprise Advisor audit" }),
        "No advisor scan of this account in this browser yet. Run the Enterprise Advisor from the toolbar, then Rescan here to send its score to Arc.",
      );
    }
    const color = (s) => (s >= 75 ? "#12a150" : s >= 50 ? "#f59e0b" : "#d1293d");
    const cats = a.categories
      .slice()
      .sort((x, y) => x.score - y.score)
      .map((c) =>
        h(
          "div",
          { style: "margin-top:6px" },
          h("div", { class: "row small", style: "justify-content:space-between" }, h("span", { text: c.label }), h("b", { text: c.score })),
          h("div", { class: "bar" }, h("i", { style: "width:" + c.score + "%;background:" + color(c.score) })),
        ),
      );
    const top = a.initiatives.slice(0, 3).map((i) => h("div", { class: "row small", style: "margin-top:4px" }, h("span", { class: "chip sev-" + i.severity, text: i.severity }), h("span", { text: i.title })));
    return h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "sum" },
        kit.ring(a.score, 88, "ADVISOR"),
        h(
          "div",
          { style: "flex:1" },
          h("div", { class: "h2", style: "margin:0", text: "Enterprise Advisor audit" }),
          h("div", { class: "small muted", text: (state.auditSent ? "Sent to Arc · " : "") + "scanned " + new Date(a.scannedAt).toLocaleString() }),
          a.dora ? h("div", { class: "small", style: "margin-top:4px", text: Object.values(a.dora).join(" · ") }) : null,
        ),
      ),
      cats,
      top.length ? h("div", { style: "margin-top:10px" }, h("div", { class: "small muted", text: "Top initiatives" }), top) : null,
    );
  }

  NS.uiSync = {
    cards(state, H, kit) {
      const tracker = NS.tracker ? NS.tracker.card(state, H, kit) : null;
      const calls = NS.calls ? NS.calls.card(state, H, kit) : null;
      return [updateArcCard(state, H, kit), tracker, calls, auditCard(state, H, kit)];
    },
  };
})();
