// Arc Bridge — Enterprise Advisor audit (ISOLATED world).
//
// The advisor (advisor.js, MAIN world) saves its last scan to localStorage["ha_last_scan_v1"].
// This file turns that scan into the bounded arc-bridge/advisor-audit@1 summary Arc stores next
// to the sync report: overall score, rubric categories and checks, initiatives, what is going
// well, DORA-style delivery numbers and resource counts. Scores use the advisor's own rubric
// (arc/advisor-rubric.js, generated from advisor.js) so Arc shows the numbers the advisor shows.
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.audit) return;

  const KEY = "ha_last_scan_v1";
  const LIMITS = { categories: 12, checks: 20, initiatives: 20, goingWell: 10 };
  const SEVERITY = { critical: 0, high: 1, medium: 2, low: 3 };

  function readScan() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  const scoreOf = (scores, id) => {
    const s = scores && scores[id];
    return s && typeof s.score === "number" && Number.isFinite(s.score) ? Math.max(0, Math.min(100, Math.round(s.score))) : null;
  };

  function categoriesOf(scores) {
    return (NS.rubric || [])
      .map((cat) => {
        const checks = cat.checks
          .map((c) => ({ id: c.id, label: c.label, score: scoreOf(scores, c.id) }))
          .filter((c) => c.score !== null);
        if (checks.length === 0) return null;
        const score = Math.round(checks.reduce((n, c) => n + c.score, 0) / checks.length);
        return { key: cat.key, label: cat.label, score, checks: checks.slice(0, LIMITS.checks) };
      })
      .filter(Boolean)
      .slice(0, LIMITS.categories);
  }

  /** The advisor's weighted overall score (its Ra()): every scored rubric check by weight. */
  function overallOf(scores) {
    let weight = 0;
    let total = 0;
    (NS.rubric || []).forEach((cat) =>
      cat.checks.forEach((c) => {
        const s = scoreOf(scores, c.id);
        if (s !== null) {
          weight += c.w;
          total += s * c.w;
        }
      }),
    );
    return weight ? Math.round(total / weight) : 0;
  }

  function initiativesOf(list) {
    return (Array.isArray(list) ? list : [])
      .filter((i) => i && i.title)
      .map((i) => ({
        severity: String(i.severity || "medium"),
        title: String(i.title).slice(0, 200),
        detail: String(i.business_impact || i.why || i.fix || "").slice(0, 400) || undefined,
      }))
      .sort((a, b) => (SEVERITY[a.severity] ?? 9) - (SEVERITY[b.severity] ?? 9))
      .slice(0, LIMITS.initiatives);
  }

  /** The strongest checks, worded as the rubric words them. */
  function goingWellOf(categories) {
    return categories
      .flatMap((c) => c.checks)
      .filter((c) => c.score >= 80)
      .sort((a, b) => b.score - a.score)
      .slice(0, LIMITS.goingWell)
      .map((c) => c.label);
  }

  const hours = (ms) => (ms >= 86400000 ? (ms / 86400000).toFixed(1) + " d" : (ms / 3600000).toFixed(1) + " h");

  function doraOf(v) {
    if (!v || typeof v !== "object") return undefined;
    const dora = {};
    const perDay = v.prod_deploys_per_day || v.deploys_per_day;
    if (perDay > 0) dora.deploymentFrequency = perDay >= 1 ? perDay.toFixed(1) + "/day" : (perDay * 7).toFixed(1) + "/week";
    if (v.p50_lead_time_ms > 0) dora.leadTime = hours(v.p50_lead_time_ms) + " (p50)";
    if (typeof v.change_failure_rate === "number" && (v.prod_deploys || v.prod_failed || v.change_failure_rate)) {
      dora.changeFailureRate = Math.round(v.change_failure_rate) + "%";
    }
    if (v.mttr_ms > 0) dora.mttr = hours(v.mttr_ms);
    return Object.keys(dora).length ? dora : undefined;
  }

  function countsOf(D) {
    const counts = {};
    const pick = { orgs: "org_count", projects: "project_count", pipelines: "pipeline_count", templates: "template_count", delegates: "delegate_count", services: "service_count", environments: "environment_count" };
    Object.keys(pick).forEach((k) => {
      const n = D[pick[k]];
      if (typeof n === "number" && n >= 0) counts[k] = n;
    });
    return counts;
  }

  /**
   * The audit of the last advisor scan of `accountId`, or null when there is no scan of this
   * account in this browser yet (run the Enterprise Advisor first).
   */
  function build(engagementId, accountId, scan = readScan()) {
    if (!scan || !scan.D || !scan.D.scores) return null;
    const scannedAccount = scan.acct || scan.D.account_id;
    if (scannedAccount && accountId && scannedAccount !== accountId) return null;
    const D = scan.D;
    const categories = categoriesOf(D.scores);
    if (categories.length === 0) return null;
    return {
      schema: "arc-bridge/advisor-audit@1",
      engagementId,
      accountId,
      scannedAt: new Date(scan.ts || D.generated_at || Date.now()).toISOString(),
      score: overallOf(D.scores),
      categories,
      initiatives: initiativesOf(D.initiatives),
      goingWell: goingWellOf(categories),
      dora: doraOf(D.velocity_analysis),
      counts: countsOf(D),
    };
  }

  NS.audit = { build, readScan, KEY };
})();
