// Arc Bridge — the Delivery tracker card for the in-page panel (ISOLATED world).
//
// After a sync, Arc proposes the delivery-tracker rows this account proves (an SSO provider,
// a connected repo, a passing check). The engineer picks which to apply; Arc writes them to the
// tracker, logged as Arc Sync with the evidence. Arc then returns a notify draft: the Slack
// message, the Kantata post and the Kantata stories the update completes. The engineer can edit
// the text; nothing leaves the browser until they press Send, and then the background sends it
// with their own Kantata token and the customer's Slack webhook (arc/arc-notify.js).
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.tracker) return;

  const path = (id) => "/api/bridge/v1/sync/" + encodeURIComponent(id) + "/tracker";
  const msg = (e) => String((e && e.message) || e);

  const BLOCKED = {
    "no-snapshot": "Sync this account first; Arc proposes tracker rows from the stored snapshot.",
    "wrong-account": "This account is not the one linked to the engagement, so nothing is written to the tracker.",
    "no-tracker": "This engagement has no delivery tracker yet. Import or start one in Arc → Delivery tracker.",
  };

  function show(state, res, result) {
    const prev = state.tracker || {};
    const proposals = (res && res.proposals) || [];
    state.tracker = {
      proposals,
      selected: new Set(proposals.map((p) => p.id)),
      blocked: res && res.blocked,
      result: result || null,
      error: null,
      notify: prev.notify || null,
      targets: prev.targets || null,
      sent: prev.sent || null,
    };
  }

  async function load(ctx) {
    try {
      show(ctx.state, await ctx.arc("GET", path(ctx.state.engagement.id)));
    } catch (e) {
      ctx.state.tracker = { proposals: [], selected: new Set(), error: "Could not load the delivery tracker: " + msg(e) };
    }
  }

  async function apply(ctx) {
    const { state } = ctx;
    const tr = state.tracker;
    const ids = tr ? tr.proposals.filter((p) => tr.selected.has(p.id)).map((p) => p.id) : [];
    if (!ids.length || state.busy) return;
    state.busy = "tracker";
    tr.error = null;
    ctx.render();
    try {
      const res = await ctx.arc("POST", path(state.engagement.id), { proposalIds: ids });
      show(state, res, { applied: res.applied.length, skipped: res.skipped.length });
      const n = res.notify;
      state.tracker.notify = n ? { customerName: n.customerName, slackText: n.slackText, kantataPost: n.kantataPost, stories: n.completedStories || [] } : null;
      state.tracker.sent = null;
      state.tracker.targets = n ? await ctx.bg({ type: "arc-notify-targets", accountId: state.account.id }).catch(() => null) : null;
      state.log.unshift({ at: new Date().toISOString(), outcome: "created", title: "Updated the delivery tracker", detail: res.applied.map((p) => p.rowLabel + " → " + p.to).join("; ") });
      ctx.toast("Delivery tracker updated — " + res.applied.length + " row(s)");
    } catch (e) {
      state.tracker.error = "Could not update the tracker: " + msg(e);
    }
    state.busy = null;
    ctx.render();
  }

  async function send(ctx) {
    const { state } = ctx;
    const tr = state.tracker;
    const n = tr && tr.notify;
    if (!n || state.busy) return;
    state.busy = "notify";
    ctx.render();
    try {
      const res = await ctx.bg({ type: "arc-notify-send", accountId: state.account.id, slackText: n.slackText, kantataPost: n.kantataPost, stories: n.stories });
      tr.sent = res;
      (res.results || []).forEach((r) => state.log.unshift({ at: res.at || new Date().toISOString(), outcome: r.ok ? "created" : "failed", title: r.label, detail: r.ok ? "sent" : r.error }));
      const sent = (res.results || []).filter((r) => r.ok).length;
      ctx.toast(res.ok ? "Sent — Kantata and Slack are up to date" : sent + " of " + (res.results || []).length + " sent; see the card", !res.ok);
    } catch (e) {
      tr.sent = { ok: false, results: [{ id: "send", label: "Send", ok: false, error: msg(e) }] };
    }
    state.busy = null;
    ctx.render();
  }

  function handlers(ctx) {
    return {
      onTrToggle: (id) => {
        const sel = ctx.state.tracker && ctx.state.tracker.selected;
        if (!sel) return;
        if (sel.has(id)) sel.delete(id);
        else sel.add(id);
        ctx.render();
      },
      onTrAll: (on) => {
        const tr = ctx.state.tracker;
        if (!tr) return;
        tr.selected = new Set(on ? tr.proposals.map((p) => p.id) : []);
        ctx.render();
      },
      onTrApply: () => apply(ctx),
      onTrEdit: (field, value) => {
        const n = ctx.state.tracker && ctx.state.tracker.notify;
        if (n) n[field] = value;
      },
      onTrSend: () => send(ctx),
      onTrDismiss: () => {
        if (ctx.state.tracker) ctx.state.tracker.notify = null;
        ctx.render();
      },
    };
  }

  // ---------------------------------------------------------------- rendering

  function proposalRow(h, tr, H, p) {
    return h(
      "label",
      { class: "it", style: "display:flex;gap:8px;align-items:flex-start;cursor:pointer;padding:8px 2px" },
      h("input", { type: "checkbox", checked: tr.selected.has(p.id), onchange: () => H.onTrToggle(p.id), style: "margin-top:2px" }),
      h(
        "div",
        { style: "flex:1;min-width:0" },
        h(
          "div",
          { class: "row" },
          h("span", { class: "chip " + (p.completes ? "s-done" : "s-missing"), text: p.to }),
          h("span", { class: "it-t", text: p.rowLabel }),
          p.kantataStoryId ? h("span", { class: "chip s-manual", title: "Kantata story " + p.kantataStoryId, text: "Kantata #" + p.kantataStoryId }) : null,
        ),
        h("div", { class: "it-src", text: [p.sectionTitle, (p.from || "blank") + " → " + p.to, p.evidence].filter(Boolean).join(" · ") }),
      ),
    );
  }

  function targetLine(h, t) {
    if (!t) return null;
    const parts = [
      t.kantata ? "Kantata project " + t.workspaceId : "Kantata skipped: " + t.kantataWhy,
      t.slack ? "Slack channel webhook" : "Slack skipped: " + t.slackWhy,
    ];
    return h("div", { class: "small muted", style: "margin:4px 0", text: "Sends to " + parts.join(" · ") + (t.simulated ? " (simulated endpoints)" : "") });
  }

  function sentList(h, sent) {
    if (!sent) return null;
    return h(
      "div",
      { style: "margin-top:6px" },
      (sent.results || []).map((r) => h("div", { class: "row small", style: "margin-top:3px" }, h("b", { class: r.ok ? "ok" : "", text: r.ok ? "✓" : r.skipped ? "–" : "✗" }), h("span", { text: r.label + (r.ok ? "" : " — " + r.error) }))),
    );
  }

  function notifyBlock(h, state, H) {
    const tr = state.tracker;
    const n = tr.notify;
    if (!n) return null;
    const busy = state.busy === "notify";
    const t = tr.targets;
    const nothing = t && !t.kantata && !t.slack;
    const sentOk = tr.sent && tr.sent.ok;
    const area = (field, rows) => h("textarea", { class: "out", style: "min-height:" + rows * 18 + "px", oninput: (e) => H.onTrEdit(field, e.target.value), readonly: sentOk ? true : null }, n[field]);
    return h(
      "div",
      { style: "margin-top:10px;border-top:1px solid #e5e9f0;padding-top:10px" },
      h("div", { class: "row", style: "justify-content:space-between" }, h("div", { class: "h2", style: "margin:0", text: "Tell the team" }), h("button", { class: "btn sm", onclick: () => H.onTrDismiss(), text: sentOk ? "Done" : "Not now" })),
      h("p", { class: "small muted", style: "margin:2px 0 6px", text: "Nothing is sent until you press Send. Edit the text first if you like." }),
      n.stories.length
        ? h("div", { class: "small", style: "margin-bottom:6px;display:flex;flex-wrap:wrap;gap:4px;align-items:center" }, h("span", { text: "Marks completed in Kantata:" }), n.stories.map((s) => h("span", { class: "chip s-done", style: "max-width:100%;white-space:normal;overflow-wrap:anywhere", text: s.title + " #" + s.storyId })))
        : h("div", { class: "small muted", style: "margin-bottom:6px", text: "No linked Kantata story completes with this update." }),
      h("div", { class: "small muted", text: "Slack message" }),
      area("slackText", 5),
      h("div", { class: "small muted", style: "margin-top:6px", text: "Kantata project post" }),
      area("kantataPost", 4),
      targetLine(h, t),
      sentOk ? null : h("button", { class: "btn sm pri", style: "margin-top:6px", disabled: busy || nothing, onclick: () => H.onTrSend(), text: busy ? "Sending…" : "Send to Kantata and Slack" }),
      sentList(h, tr.sent),
    );
  }

  function card(state, H, kit) {
    const h = kit.h;
    const tr = state.tracker;
    if (!tr) return null;
    const proposals = tr.proposals || [];
    const chosen = proposals.filter((p) => tr.selected.has(p.id)).length;
    const busy = state.busy === "tracker";
    const head = h(
      "div",
      { class: "row", style: "justify-content:space-between;margin-bottom:6px" },
      h("div", { class: "h2", style: "margin:0", text: "Delivery tracker" }),
      proposals.length
        ? h(
            "div",
            { class: "row" },
            h("button", { class: "btn sm", onclick: () => H.onTrAll(chosen < proposals.length), text: chosen < proposals.length ? "Select all" : "Clear" }),
            h("button", { class: "btn sm pri", disabled: busy || chosen === 0, onclick: () => H.onTrApply(), text: busy ? "Updating…" : "Update tracker (" + chosen + ")" }),
          )
        : null,
    );
    const notes = [];
    if (tr.result) notes.push(h("div", { class: "bp", text: "Updated " + tr.result.applied + " tracker row(s), logged as Arc Sync with the evidence." + (tr.result.skipped ? " " + tr.result.skipped + " skipped (no longer proposed)." : "") }));
    if (tr.error) notes.push(h("div", { class: "bp no", text: tr.error }));
    if (tr.blocked) notes.push(h("div", { class: "muted small", text: BLOCKED[tr.blocked] || tr.blocked }));
    else if (!proposals.length && !tr.error) notes.push(h("div", { class: "muted small", text: "The tracker already matches what this account shows." }));
    return h(
      "div",
      { class: "card" },
      head,
      h("p", { class: "small muted", style: "margin:0 0 6px", text: "Moves the tracker rows this account proves forward; never back. Kantata and Slack are told only when you press Send." }),
      notes,
      proposals.map((p) => proposalRow(h, tr, H, p)),
      notifyBlock(h, state, H),
    );
  }

  NS.tracker = { load, handlers, card };
})();
