// Arc Bridge — turns the Companion's stored calls into what Arc's calls bridge takes
// (POST /api/bridge/v1/sync/:id/calls). Pure: no chrome APIs, so the background (importScripts)
// and the specs share it. Only calls that have started are sent; a planned call has no time yet.
(function (root) {
  const NS = (root.ArcCalls = root.ArcCalls || {});
  if (NS.collect) return;

  const MAX_CALLS = 60;
  const str = (v) => (typeof v === "string" ? v.trim() : "");

  function minutesOf(call) {
    if (typeof call.minutes === "number" && call.minutes > 0) return Math.round(call.minutes);
    const ms = (call.segments || []).reduce((n, sg) => {
      const a = Date.parse(sg.start);
      const b = sg.end ? Date.parse(sg.end) : NaN;
      return n + (Number.isFinite(a) && Number.isFinite(b) && b > a ? b - a : 0);
    }, 0);
    return Math.round(ms / 60000);
  }

  function noteOf(note) {
    const out = { id: str(note.id), kind: str(note.kind) || "note", text: str(note.text) };
    if (str(note.module)) out.module = str(note.module);
    if (str(note.owner)) out.owner = str(note.owner);
    if (str(note.at) && !Number.isNaN(Date.parse(note.at))) out.at = note.at;
    return out;
  }

  function callOf(call) {
    const start = (call.segments || []).map((sg) => sg.start).find((s) => !Number.isNaN(Date.parse(s)));
    if (!start) return null;
    const durationMin = minutesOf(call);
    if (durationMin <= 0) return null;
    return {
      externalId: str(call.id) || "call-" + call.n,
      start: new Date(start).toISOString(),
      durationMin,
      title: str(call.eventTitle) || "Call #" + (call.n || 1),
      attendees: Array.isArray(call.attendees) ? call.attendees.length : 0,
      source: "companion",
      notes: (call.notes || []).filter((n) => n && str(n.id) && str(n.text)).map(noteOf),
    };
  }

  /** The Companion customer key for a Harness account: the key itself or a harnessAccountId match. */
  function customerKey(store, accountId) {
    const cs = (store && store.customers) || {};
    if (!accountId) return "";
    if (cs[accountId]) return accountId;
    return Object.keys(cs).find((k) => cs[k] && cs[k].harnessAccountId === accountId) || "";
  }

  /** { key, customerName, calls } for the account; calls is empty when the Companion has none. */
  function collect(store, accountId) {
    const key = customerKey(store, accountId);
    const list = key ? (store.calls && store.calls[key]) || [] : [];
    const calls = list.map(callOf).filter(Boolean).slice(0, MAX_CALLS);
    const customer = key ? store.customers[key] : null;
    return { key, customerName: (customer && customer.name) || "", calls };
  }

  NS.collect = collect;
  NS.callOf = callOf;
  NS.customerKey = customerKey;
})(globalThis);
