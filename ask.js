// Ask: instant answers during a call.
//   1. Offline first: the bundled KB (kb.js best practices + failure fixes), a short set of
//      questions customers ask on almost every onboarding call, and the sections of the
//      bundled architecture guide. Answers in milliseconds, works with no network.
//   2. Optional: Claude with web search limited to developer.harness.io, when an Anthropic API
//      key is set in Setup. Only the question and a one-line engagement context are sent.
//
//   HAAsk.search(question, { kb })          -> [{ kind, key, title, answer, steps, doc, guide, score }]
//   HAAsk.questionsIn(text)                  -> ["…?", …]   questions spoken in a transcript
//   HAAsk.askClaude(question, ctx, cfg)      -> Promise<{ text, sources }>
(function (root) {
  "use strict";

  var STOP = /^(a|an|the|is|are|do|does|did|can|could|we|i|you|our|my|your|to|of|in|on|for|and|or|with|how|what|why|when|where|which|it|be|this|that|there|have|has|should|would|will|at|by|from|me|us|any|way|get|use|using|set|up)$/;
  function words(t) {
    return String(t || "").toLowerCase().replace(/<[^>]+>/g, " ").split(/[^a-z0-9+#.]+/).filter(function (w) { return w.length > 1 && !STOP.test(w); });
  }
  function strip(h) { return String(h || "").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(); }
  // A few synonyms customers use for the same thing.
  var SYN = { opa: ["policy", "policies", "governance", "rego"], policy: ["opa"], freeze: ["blackout", "change"], secret: ["secrets", "vault", "credential", "password"],
    delegate: ["delegates", "agent", "runner"], k8s: ["kubernetes", "cluster", "eks", "gke", "aks"], kubernetes: ["k8s"], template: ["templates", "reuse"],
    approval: ["approve", "approvals", "gate"], rollback: ["revert", "undo"], cache: ["caching"], sso: ["saml", "okta", "login", "oidc"], rbac: ["role", "roles", "permission", "permissions", "access"],
    terraform: ["iacm", "workspace", "tofu"], canary: ["bluegreen", "progressive"], test: ["tests", "ti", "intelligence"], gitops: ["argo", "argocd"], image: ["docker", "container"] };
  function expand(ws) {
    var out = ws.slice();
    ws.forEach(function (w) { (SYN[w] || []).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); }); });
    return out;
  }

  // Questions that come up on most onboarding calls, answered the way a PS engineer would.
  var FAQ = [
    { key: "faq_delegate_ports", q: "What ports or firewall rules does the delegate need?", a: "Outbound only. The delegate opens HTTPS 443 (and a secure WebSocket over 443) to app.harness.io. No inbound rule is ever needed. Allow egress to app.harness.io, your registries and your clusters' API servers.", doc: "https://developer.harness.io/docs/platform/references/permissions-and-ports-for-harness-connections", guide: "s14" },
    { key: "faq_delegate_size", q: "How big should the delegate be and how many?", a: "Start at 1 CPU / 2 GiB per replica, run at least 2 replicas per network zone for HA, and scale on CPU. One delegate group per network boundary (e.g. prod VPC, non-prod VPC), tagged so steps can target it.", doc: "https://developer.harness.io/docs/platform/delegates/delegate-concepts/delegate-overview/", guide: "s5" },
    { key: "faq_secrets_where", q: "Where are secrets stored and who can read them?", a: "In the secret manager you connect (Vault, AWS SM, Azure KV, GCP SM) or Harness' built-in one. Pipelines reference secrets by id; values are decrypted on the delegate at run time and masked in logs. Read access follows RBAC on the scope the secret lives in.", doc: "https://developer.harness.io/docs/platform/secrets/secrets-management/harness-secret-manager-overview", guide: "s9" },
    { key: "faq_rbac_model", q: "How should we set up RBAC?", a: "Bind roles to user groups (synced from your IdP), never to users. Three bindings cover most teams: platform admins at account, team leads as project admin, engineers as pipeline executor. Use resource groups to separate prod from non-prod.", doc: "https://developer.harness.io/docs/platform/role-based-access-control/rbac-in-harness", guide: "s3" },
    { key: "faq_org_structure", q: "How should we structure orgs and projects?", a: "Pick one org axis and keep it (business unit or product line). One project per team or service group. Push shared things (templates, connectors, secret managers) up to org or account; keep everything else in the project.", doc: "https://developer.harness.io/docs/platform/organizations-and-projects/projects-and-organizations", guide: "s10" },
    { key: "faq_gitx", q: "Can pipelines live in Git?", a: "Yes, Git Experience stores pipelines, templates, services and environments as YAML in your repo. Edits in the UI become commits; branches give you review. Turn it on per entity (Remote) or as the project default.", doc: "https://developer.harness.io/docs/platform/git-experience/git-experience-overview", guide: "s10" },
    { key: "faq_approvals", q: "How do approvals work for production?", a: "Add a Harness Approval step (user group based), or a Jira / ServiceNow approval that waits on the ticket state. Enforce it with an OPA policy so no prod stage can be saved without one.", doc: "https://developer.harness.io/docs/platform/approvals/approvals-tutorials/adding-harness-approval-stages", guide: "s8" },
    { key: "faq_rollback", q: "How does rollback work?", a: "Every CD stage has a rollback section that runs on failure (failure strategy: Stage Rollback). Kubernetes rolling and canary deployments roll back to the last successful release automatically. Pair it with Continuous Verification to roll back on bad metrics.", doc: "https://developer.harness.io/docs/continuous-delivery/manage-deployments/rollback-deployments", guide: "s8" },
    { key: "faq_build_infra", q: "Which build infrastructure should we use?", a: "Harness Cloud for speed with no setup (hosted Linux, macOS, Windows). Kubernetes build infra when builds must run inside your network. VMs for Docker-in-Docker heavy or Windows builds you host.", doc: "https://developer.harness.io/docs/continuous-integration/use-ci/set-up-build-infrastructure/which-build-infrastructure-is-right-for-me/", guide: "s6" },
    { key: "faq_cache", q: "How do we speed up builds?", a: "Turn on Cache Intelligence (automatic dependency caching on Harness Cloud), Docker layer caching for image builds, and Test Intelligence to run only the tests affected by the change.", doc: "https://developer.harness.io/docs/continuous-integration/use-ci/caching-ci-data/cache-intelligence", guide: "s7" },
    { key: "faq_sso", q: "How do we connect Okta / Entra ID SSO?", a: "Account Settings → Authentication → SAML. Upload your IdP metadata, map the groups attribute, then link Harness user groups to IdP groups so membership syncs. Test with one user before making SAML the default login.", doc: "https://developer.harness.io/docs/platform/authentication/single-sign-on-saml", guide: "s3" },
    { key: "faq_api_keys", q: "How do we automate against the Harness API?", a: "Create a service account with a narrow role, give it an API key, and create tokens with an expiry. Use the token as x-api-key. Rotate tokens on a schedule; never use a personal access token in automation.", doc: "https://developer.harness.io/docs/platform/automation/api/add-and-manage-api-keys", guide: "s9" },
    { key: "faq_terraform_state", q: "Where does Terraform state go with IaCM?", a: "Harness IaCM hosts state for each workspace (encrypted, versioned, locked during runs). You can migrate existing state in. Plans run on your delegate or Harness Cloud and cost estimates show on the plan.", doc: "https://developer.harness.io/docs/infra-as-code-management/", guide: "s21" },
    { key: "faq_sto_scanners", q: "Which security scanners does STO support?", a: "40+ scanners: Snyk, SonarQube, Checkmarx, Veracode, Aqua Trivy, Grype, Wiz, Prisma and more, plus Harness-built ones. Results are normalised and deduplicated; set fail-on-severity to gate the pipeline.", doc: "https://developer.harness.io/docs/security-testing-orchestration/", guide: "s20" },
    { key: "faq_freeze", q: "Can we block deployments during a change freeze?", a: "Yes, freeze windows. Define them at account, org or project, scope them to environment types (e.g. Production), and add user groups that may override. Pipelines that would deploy are blocked during the window.", doc: "https://developer.harness.io/docs/continuous-delivery/manage-deployments/deployment-freeze", guide: "s18" },
    { key: "faq_gitops_argo", q: "Can we use our existing Argo CD?", a: "Yes. Install a Harness GitOps agent (it's Argo CD under the hood) or bring your own Argo CD and register it. Applications, sync and rollback then show in Harness with RBAC and audit, and pipelines can sync apps as a step.", doc: "https://developer.harness.io/docs/continuous-delivery/gitops/", guide: "s13" }
  ];

  var GUIDE = [
    ["s3", "Account, org, project and RBAC"], ["s4", "What happens when you click Run"], ["s5", "The delegate end to end"], ["s6", "Build farms"],
    ["s7", "CI lifecycle"], ["s8", "CD lifecycle"], ["s9", "Secrets and who can read them"], ["s10", "Best practices"], ["s11", "Anti-patterns"],
    ["s13", "Deployment types"], ["s14", "Connection matrix and firewall"], ["s17", "Code repository and artifact registry"], ["s18", "Release orchestration and freezes"],
    ["s19", "Feature flags"], ["s20", "Security testing and supply chain"], ["s21", "IaC and database DevOps"], ["s22", "Verification and SRE"],
    ["s23", "Cost management"], ["s24", "Developer portal and insights"], ["s26", "SaaS vs self-managed"], ["s27", "Best practices across modules"], ["s28", "Twelve-month plan"]
  ];

  var index = null;
  function build(kb) {
    var out = [];
    FAQ.forEach(function (f) { out.push({ kind: "faq", key: f.key, title: f.q, answer: f.a, steps: [], doc: f.doc, guide: f.guide, text: words(f.q + " " + f.q + " " + f.a) }); });
    if (kb && kb.bestPractice) Object.keys(kb.bestPractice).forEach(function (k) {
      var b = kb.bestPractice[k];
      var title = b.label || k.replace(/^(gr|cd|ci|account|module|iacm)_/, "").replace(/_/g, " ");
      out.push({ kind: "practice", key: k, title: title.charAt(0).toUpperCase() + title.slice(1), answer: strip(b.summary), steps: [strip(b.how)].filter(Boolean), yaml: b.yaml || "", pitfalls: strip(b.pitfalls), doc: b.doc || "",
        text: words(k.replace(/_/g, " ") + " " + title + " " + title + " " + b.summary + " " + b.how + " " + (b.pitfalls || "")) });
    });
    if (kb && kb.failures) Object.keys(kb.failures).forEach(function (k) {
      var f = kb.failures[k];
      out.push({ kind: "fix", key: k, title: f.label || k, answer: strip(f.rootCause), steps: (f.fixes || []).map(strip).slice(0, 4), doc: f.doc || "",
        text: words(k.replace(/_/g, " ") + " " + f.label + " " + f.label + " " + f.rootCause + " " + (f.fixes || []).join(" ")) });
    });
    GUIDE.forEach(function (g) { out.push({ kind: "guide", key: g[0], title: "Guide §" + g[0].slice(1) + " · " + g[1], answer: "", steps: [], guide: g[0], text: words(g[1] + " " + g[1]) }); });
    // document frequency for idf weighting
    var df = {};
    out.forEach(function (d) { var seen = {}; d.text.forEach(function (w) { if (!seen[w]) { seen[w] = 1; df[w] = (df[w] || 0) + 1; } }); });
    return { docs: out, df: df, n: out.length };
  }

  function search(q, opts) {
    opts = opts || {};
    var kb = opts.kb || root.HAKB;
    if (!index || index.kb !== kb) { index = build(kb); index.kb = kb; }
    var qs = expand(words(q));
    if (!qs.length) return [];
    var res = index.docs.map(function (d) {
      var tf = {}; d.text.forEach(function (w) { tf[w] = (tf[w] || 0) + 1; });
      var score = 0, hit = 0;
      qs.forEach(function (w, i) {
        var t = tf[w] || 0;
        // light prefix match ("pipelines" ~ "pipeline")
        if (!t && w.length > 4) Object.keys(tf).some(function (x) { if (x.length > 4 && (x.indexOf(w.slice(0, -1)) === 0 || w.indexOf(x.slice(0, -1)) === 0)) { t = tf[x] / 2; return true; } return false; });
        if (t) { hit++; score += (1 + Math.log(t)) * Math.log(1 + index.n / (index.df[w] || 1)) * (i < words(q).length ? 1 : 0.5); }
      });
      if (!hit) return null;
      score *= hit / qs.length + 0.5;
      if (d.kind === "faq") score *= 1.3;
      if (d.kind === "guide") score *= 0.6;
      return Object.assign({ score: Math.round(score * 10) / 10 }, d, { text: undefined });
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score; });
    return res.slice(0, opts.limit || 5);
  }

  // Pull questions out of live captions / a transcript (latest first, de-duplicated).
  var QSTART = /^(how|what|why|when|where|which|can|could|do|does|is|are|should|would|will|who)\b/i;
  function questionsIn(text, max) {
    var parts = String(text || "").split(/(?<=[?.!])\s+|\n+/);
    var out = [], seen = {};
    for (var i = parts.length - 1; i >= 0 && out.length < (max || 5); i--) {
      var p = parts[i].replace(/^[A-Z][\w .'-]{0,30}:\s*/, "").trim();
      if (p.length < 12 || p.length > 240) continue;
      if (!/\?$/.test(p) && !QSTART.test(p)) continue;
      if (!/harness|pipeline|deleg|connector|secret|deploy|build|cache|rbac|role|sso|policy|opa|template|terraform|iacm|sto|scan|gitops|argo|approval|rollback|freeze|k8s|kubernetes|cluster|vault|artifact|registry|license|service|environment|trigger|webhook|api|token|test|canary|blue/i.test(p)) continue;
      var k = p.toLowerCase().replace(/[^a-z ]/g, "");
      if (seen[k]) continue; seen[k] = 1; out.push(p);
    }
    return out;
  }

  // ------------------------------------------------------- Claude (optional)
  var API = "https://api.anthropic.com/v1/messages";
  function askClaude(question, ctx, cfg) {
    cfg = cfg || {};
    if (!cfg.apiKey) return Promise.reject(new Error("Add an Anthropic API key in Setup to ask Claude."));
    var local = search(question, { limit: 3 }).filter(function (r) { return r.kind !== "guide"; });
    var context = local.map(function (r) { return "- " + r.title + ": " + r.answer + (r.steps.length ? " Steps: " + r.steps.join(" ") : ""); }).join("\n");
    var system = "You are a Harness professional services engineer answering a customer's question live on a call. " +
      "Answer in at most 5 short sentences or bullets the engineer can read aloud, then the exact UI path or YAML if it helps. " +
      "Use developer.harness.io as the source of truth and cite the page. If you are not sure, say so.";
    var body = {
      model: cfg.model || "claude-opus-5-5",
      max_tokens: 1200,
      system: system,
      output_config: { effort: "low" },
      fallbacks: "default",
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3, allowed_domains: ["developer.harness.io"] }],
      messages: [{ role: "user", content: (ctx && ctx.summary ? "Engagement: " + ctx.summary + "\n\n" : "") + (context ? "Notes from our internal KB:\n" + context + "\n\n" : "") + "Customer question: " + question }]
    };
    return fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true", "anthropic-beta": "server-side-fallback-2026-07-01" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error((j && j.error && j.error.message) || "Claude returned HTTP " + r.status);
        if (j.stop_reason === "refusal") throw new Error("Claude declined to answer this one.");
        var text = [], sources = [];
        (j.content || []).forEach(function (b) {
          if (b.type === "text") {
            text.push(b.text);
            (b.citations || []).forEach(function (c) { if (c.url && sources.indexOf(c.url) < 0) sources.push(c.url); });
          }
        });
        return { text: text.join("").trim(), sources: sources.slice(0, 4), model: j.model };
      });
    });
  }

  var api = { FAQ: FAQ, GUIDE: GUIDE, search: search, questionsIn: questionsIn, askClaude: askClaude, words: words };
  root.HAAsk = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
