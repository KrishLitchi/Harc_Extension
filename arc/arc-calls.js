// Arc Bridge — the Calls & decisions card for the in-page panel (ISOLATED world).
//
// Arc keeps the engagement's call log: the cadence against what the package expects, call slots
// that suit both time zones, the decisions taken in calls (Harness suggested X; the customer
// accepted or declined) and the signals worth flagging (an architecture disagreement, a blocker).
// "Send calls to Arc" posts the Companion's stored calls and notes for this account. The Slack
// draft for open signals is editable; it is posted to the customer's channel only when the
// engineer presses Send, by the background with the customer's own webhook (arc/arc-notify.js).
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.calls) return;

  const path = (id) => "/api/bridge/v1/sync/" + encodeURIComponent(id) + "/calls";
  const msg = (e) => String((e && e.message) || e);
  const zone = () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      return "";
    }
  };

  function show(state, summary, extra) {
    const prev = state.calls || {};
    state.calls = {
      summary,
      result: (extra && extra.result) || null,
      error: null,
      draft: summary && summary.slackDraft ? (prev.draftFor === summary.slackDraft ? prev.draft : summary.slackDraft) : null,
      draftFor: summary ? summary.slackDraft : null,
      sent: prev.draftFor === (summary && summary.slackDraft) ? prev.sent : null,
    };
  }

  async function load(ctx) {
    const z = zone();
    try {
      show(ctx.state, await ctx.arc("GET", path(ctx.state.engagement.id) + (z ? "?tz=" + encodeURIComponent(z) : "")));
    } catch (e) {
      ctx.state.calls = { summary: null, error: "Could not load calls: " + msg(e) };
    }
  }

  async function push(ctx) {
    const { state } = ctx;
    if (state.busy) return;
    state.busy = "calls";
    if (state.calls) state.calls.error = null;
    ctx.render();
    try {
      const got = await ctx.bg({ type: "arc-calls-collect", accountId: state.account.id });
      const calls = (got && got.calls) || [];
      if (!calls.length) {
        state.calls = Object.assign(state.calls || {}, { error: "The Companion has no finished calls for this account yet. Run a call in the side panel first." });
      } else {
        const res = await ctx.arc("POST", path(state.engagement.id), { accountId: state.account.id, timeZone: zone() || undefined, calls });
        show(state, res, { result: { added: res.added, updated: res.updated, newDecisions: res.newDecisions, newSignals: res.newSignals } });
        state.log.unshift({ at: new Date().toISOString(), outcome: "created", title: "Sent calls to Arc", detail: calls.length + " call(s), " + res.newDecisions + " new decision(s), " + res.newSignals + " new signal(s)" });
        ctx.toast("Calls sent to Arc — " + calls.length + " call(s)");
      }
    } catch (e) {
      state.calls = Object.assign(state.calls || {}, { error: "Could not send calls: " + msg(e) });
    }
    state.busy = null;
    ctx.render();
  }

  async function send(ctx) {
    const { state } = ctx;
    const c = state.calls;
    if (!c || !c.draft || state.busy) return;
    state.busy = "calls-notify";
    ctx.render();
    try {
      const res = await ctx.bg({ type: "arc-notify-send", accountId: state.account.id, slackText: c.draft });
      c.sent = res;
      (res.results || []).forEach((r) => state.log.unshift({ at: res.at || new Date().toISOString(), outcome: r.ok ? "created" : "failed", title: r.label, detail: r.ok ? "sent" : r.error }));
      ctx.toast(res.ok ? "Signals posted to Slack" : "Slack was not sent; see the card", !res.ok);
    } catch (e) {
      c.sent = { ok: false, results: [{ id: "slack", label: "Slack", ok: false, error: msg(e) }] };
    }
    state.busy = null;
    ctx.render();
  }

  function handlers(ctx) {
    return {
      onCallsPush: () => push(ctx),
      onCallsEdit: (value) => {
        if (ctx.state.calls) ctx.state.calls.draft = value;
      },
      onCallsSend: () => send(ctx),
    };
  }

  // ---------------------------------------------------------------- rendering

  const HEALTH = {
    on_track: ["s-done", "On track"],
    behind: ["s-drift", "Behind"],
    off_track: ["sev-high", "Off track"],
    unknown: ["s-needs-answer", "No calls yet"],
  };
  const OUTCOME = { accepted: "s-done", declined: "sev-high", deferred: "s-drift", open: "s-needs-answer" };
  const KIND = { disagreement: "Architecture disagreement", blocker: "Blocker", escalation: "Escalation", risk: "Risk" };

  function cadenceBlock(h, s) {
    const cd = s.cadence;
    const [cls, label] = HEALTH[cd.health] || HEALTH.unknown;
    const last = cd.actual.daysSinceLastCall === null ? "no calls yet" : "last call " + cd.actual.daysSinceLastCall + " day(s) ago";
    return h(
      "div",
      { style: "margin-bottom:8px" },
      h("div", { class: "row" }, h("span", { class: "chip " + cls, text: label }), h("span", { class: "it-t", text: cd.actual.hoursPerWeek + " of " + cd.expected.hoursPerWeek + " h/week" })),
      h("div", { class: "it-src", text: cd.expected.label + " · " + cd.actual.calls + " call(s) in 4 weeks · " + last }),
    );
  }

  function slotsBlock(h, s) {
    if (!s.slots.length) {
      return h("div", { class: "small muted", style: "margin-bottom:8px", text: "No hour in the next two weeks falls inside both working days (" + s.zones.engineer + " · " + s.zones.customer + ")." });
    }
    return h(
      "div",
      { style: "margin-bottom:8px" },
      h("div", { class: "small muted", text: "Next call slots (you · customer)" }),
      s.slots.slice(0, 3).map((sl) => h("div", { class: "small", style: "margin-top:2px", text: sl.engineerLabel + " · " + sl.customerLabel })),
    );
  }

  function decisionRow(h, d) {
    const links = [d.suggestedBy === "harness" ? "Harness suggested" : d.suggestedBy === "customer" ? "Customer proposed" : "", d.vpiUseCaseName, d.stakeholder].filter(Boolean).join(" · ");
    return h(
      "div",
      { class: "it", style: "padding:6px 2px" },
      h("div", { class: "row" }, h("span", { class: "chip " + (OUTCOME[d.outcome] || "s-needs-answer"), text: d.outcome }), h("span", { class: "it-t", style: "white-space:normal", text: d.text })),
      links ? h("div", { class: "it-src", text: links }) : null,
    );
  }

  function signalsBlock(h, state, H) {
    const c = state.calls;
    const open = c.summary.signals.filter((sg) => !sg.acknowledgedAt);
    if (!open.length) return null;
    const busy = state.busy === "calls-notify";
    const sentOk = c.sent && c.sent.ok;
    return h(
      "div",
      { style: "margin-top:10px;border-top:1px solid #e5e9f0;padding-top:10px" },
      h("div", { class: "h2", style: "margin:0", text: "Signals for the Echo (" + open.length + ")" }),
      open.slice(0, 5).map((sg) => h("div", { class: "small", style: "margin-top:3px", text: (KIND[sg.kind] || sg.kind) + (sg.speaker ? " (" + sg.speaker + ")" : "") + ": " + sg.text })),
      c.draft
        ? [
            h("p", { class: "small muted", style: "margin:6px 0", text: "Nothing is sent until you press Send. Edit the text first if you like." }),
            h("textarea", { class: "out", style: "min-height:90px", oninput: (e) => H.onCallsEdit(e.target.value), readonly: sentOk ? true : null }, c.draft),
            sentOk ? h("div", { class: "small", text: "✓ Posted to Slack" }) : h("button", { class: "btn sm pri", style: "margin-top:6px", disabled: busy, onclick: () => H.onCallsSend(), text: busy ? "Sending…" : "Send to Slack" }),
            c.sent && !c.sent.ok ? h("div", { class: "bp no", text: (c.sent.results || []).map((r) => r.label + ": " + r.error).join("; ") }) : null,
          ]
        : null,
    );
  }

  function card(state, H, kit) {
    const h = kit.h;
    const c = state.calls;
    if (!c) return null;
    const busy = state.busy === "calls";
    const s = c.summary;
    const head = h(
      "div",
      { class: "row", style: "justify-content:space-between;margin-bottom:6px" },
      h("div", { class: "h2", style: "margin:0", text: "Calls & decisions" }),
      h("button", { class: "btn sm pri", disabled: busy, onclick: () => H.onCallsPush(), text: busy ? "Sending…" : "Send calls to Arc" }),
    );
    const notes = [];
    if (c.result) notes.push(h("div", { class: "bp", text: "Arc logged " + c.result.added + " new and " + c.result.updated + " updated call(s): " + c.result.newDecisions + " new decision(s), " + c.result.newSignals + " new signal(s)." }));
    if (c.error) notes.push(h("div", { class: "bp no", text: c.error }));
    if (!s) return h("div", { class: "card" }, head, notes);
    const decisions = s.decisions.toSorted((a, b) => b.at.localeCompare(a.at)).slice(0, 4);
    return h(
      "div",
      { class: "card" },
      head,
      notes,
      cadenceBlock(h, s),
      slotsBlock(h, s),
      decisions.length ? h("div", {}, h("div", { class: "small muted", text: "Recent decisions (" + s.decisions.length + ")" }), decisions.map((d) => decisionRow(h, d))) : null,
      signalsBlock(h, state, H),
    );
  }

  NS.calls = { load, handlers, card };
})();
