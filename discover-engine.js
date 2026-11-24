// Discover engine: compares what a Harness account actually has (the inventory read by
// discover-reader.js) against what the engagement promised (package, intake answers,
// Kantata milestones, commitments pack). Pure functions, no DOM and no network, so the
// side panel and the node tests share it.
//
//   HADiscover.compare(inventory, plan, { now, pack, commitmentResults }) -> { rows, summary }
//   HADiscover.diff(prevRows, rows)                                         -> [{ id, title, from, to }]
//
// Every row answers one question with yes / no / partial / unknown / overdue.
(function (root) {
  "use strict";

  var STATUS = ["overdue", "no", "partial", "unknown", "yes"];
  var LABEL = { yes: "Yes", no: "No", partial: "Partly", unknown: "Can't tell", overdue: "Overdue" };
  var DAY = 86400000;

  function s(v) { return v == null ? "" : String(v).trim(); }
  function day(v) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s(v)); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; }
  function daysUntil(now, d) { return Math.round((d - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / DAY); }
  function list(a) { return Array.isArray(a) ? a : []; }
  function names(a, n) { a = list(a); return a.slice(0, n || 4).join(", ") + (a.length > (n || 4) ? " +" + (a.length - (n || 4)) + " more" : ""); }
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }

  // ------------------------------------------------------------ evidence
  // How we tell from the inventory that a module is in real use (not just licensed).
  function pipelinesWith(inv, mod) {
    return list(inv.pipelines).filter(function (p) { return list(p.modules).some(function (m) { return String(m).toLowerCase() === mod; }); });
  }
  function connectorsOf(inv, re) { return list(inv.connectors).filter(function (c) { return re.test(c.type || ""); }); }

  var USE = {
    CI: function (inv) { var p = pipelinesWith(inv, "ci"); return { n: p.length, what: plural(p.length, "CI pipeline"), items: p.map(function (x) { return x.name; }) }; },
    CD: function (inv) {
      var p = pipelinesWith(inv, "cd"), sv = list(inv.services).length;
      return { n: p.length + sv, what: plural(p.length, "CD pipeline") + ", " + plural(sv, "service"), items: p.map(function (x) { return x.name; }) };
    },
    GitOps: function (inv) { var a = list(inv.gitopsAgents); return { n: a.length, what: plural(a.length, "GitOps agent"), items: a.map(function (x) { return x.name; }), unknown: inv.gitopsAgents == null }; },
    IaCM: function (inv) { var w = list(inv.workspaces); return { n: w.length, what: plural(w.length, "IaCM workspace"), items: w.map(function (x) { return x.name; }), unknown: inv.workspaces == null }; },
    STO: function (inv) { var p = pipelinesWith(inv, "sto"); return { n: p.length, what: plural(p.length, "pipeline") + " with security scans", items: p.map(function (x) { return x.name; }) }; },
    SCS: function (inv) { var p = pipelinesWith(inv, "ssca"); return { n: p.length, what: plural(p.length, "pipeline") + " with SBOM / SLSA steps", items: p.map(function (x) { return x.name; }) }; },
    FF: function () { return { unknown: true, what: "feature flag usage is not read" }; },
    CCM: function (inv) { var c = connectorsOf(inv, /^Ce|CEAws|CEAzure|GcpCloudCost|CEK8s/i); return { n: c.length, what: plural(c.length, "cloud cost connector"), items: c.map(function (x) { return x.name; }) }; },
    CE: function () { return { unknown: true, what: "chaos experiments are not read" }; },
    SRM: function (inv) { var c = connectorsOf(inv, /Datadog|Prometheus|NewRelic|AppDynamics|Splunk|Dynatrace|Stackdriver|Elk|SumoLogic|CustomHealth/i); return { n: c.length, what: plural(c.length, "monitoring connector"), items: c.map(function (x) { return x.name; }) }; },
    IDP: function () { return { unknown: true, what: "the catalog is not read" }; },
    PL: function (inv) { var n = list(inv.orgs).length + list(inv.userGroups).length; return { n: n, what: plural(list(inv.orgs).length, "org") + ", " + plural(list(inv.userGroups).length, "user group") }; }
  };
  // Harness license codes -> engagement module codes.
  var LICENSE = { CI: "CI", CD: "CD", CF: "FF", CE: "CCM", CHAOS: "CE", CV: "SRM", SRM: "SRM", STO: "STO", SSCA: "SCS", SCS: "SCS", IACM: "IaCM", IDP: "IDP", CODE: "CODE" };
  function licensed(inv) {
    if (!inv.licenses) return null;
    var out = {};
    Object.keys(inv.licenses).forEach(function (k) {
      var code = LICENSE[String(k).toUpperCase()]; if (!code) return;
      out[code] = inv.licenses[k];
      if (code === "CD") out.GitOps = inv.licenses[k];
    });
    out.PL = { status: "ACTIVE" };
    return out;
  }

  // -------------------------------------------------- intake answer rules
  // Each rule: if an intake answer mentions the pattern, the account should have the evidence.
  var ANSWER_RULES = [
    { id: "github", re: /\bgithub\b/i, title: "GitHub connector", has: function (inv) { return connectorsOf(inv, /^Github/i); } },
    { id: "gitlab", re: /\bgitlab\b/i, title: "GitLab connector", has: function (inv) { return connectorsOf(inv, /^Gitlab/i); } },
    { id: "bitbucket", re: /\bbitbucket\b/i, title: "Bitbucket connector", has: function (inv) { return connectorsOf(inv, /^Bitbucket/i); } },
    { id: "azurerepo", re: /\bazure (devops|repos)\b/i, title: "Azure Repos connector", has: function (inv) { return connectorsOf(inv, /^AzureRepo/i); } },
    { id: "k8s", re: /\b(kubernetes|k8s|eks|gke|aks|openshift)\b/i, title: "Kubernetes cluster connector", has: function (inv) { return connectorsOf(inv, /^K8sCluster|^Rancher/i); } },
    { id: "vault", re: /\b(hashicorp )?vault\b/i, title: "Vault secret manager", has: function (inv) { return connectorsOf(inv, /^Vault/i); } },
    { id: "awssm", re: /\b(aws secrets? manager|secretsmanager)\b/i, title: "AWS Secrets Manager connector", has: function (inv) { return connectorsOf(inv, /^AwsSecretManager/i); } },
    { id: "akv", re: /\b(azure key ?vault|akv)\b/i, title: "Azure Key Vault connector", has: function (inv) { return connectorsOf(inv, /^AzureKeyVault/i); } },
    { id: "gcpsm", re: /\bgcp secret manager|google secret manager\b/i, title: "GCP Secret Manager connector", has: function (inv) { return connectorsOf(inv, /^GcpSecretManager/i); } },
    { id: "aws", re: /\b(aws|amazon web services|ecs|lambda|ec2)\b/i, title: "AWS cloud connector", has: function (inv) { return connectorsOf(inv, /^Aws$/i); } },
    { id: "gcp", re: /\b(gcp|google cloud)\b/i, title: "GCP cloud connector", has: function (inv) { return connectorsOf(inv, /^Gcp$/i); } },
    { id: "azure", re: /\bazure\b(?! (devops|repos|key ?vault|ad))/i, title: "Azure cloud connector", has: function (inv) { return connectorsOf(inv, /^Azure$/i); } },
    { id: "ecr", re: /\becr\b/i, title: "ECR access (AWS connector)", has: function (inv) { return connectorsOf(inv, /^Aws$/i); } },
    { id: "artifactory", re: /\bartifactory|jfrog\b/i, title: "Artifactory connector", has: function (inv) { return connectorsOf(inv, /^Artifactory/i); } },
    { id: "nexus", re: /\bnexus\b/i, title: "Nexus connector", has: function (inv) { return connectorsOf(inv, /^Nexus/i); } },
    { id: "docker", re: /\b(docker ?hub|docker registry|ghcr|quay)\b/i, title: "Docker registry connector", has: function (inv) { return connectorsOf(inv, /^DockerRegistry/i); } },
    { id: "jira", re: /\bjira\b/i, title: "Jira connector", has: function (inv) { return connectorsOf(inv, /^Jira/i); } },
    { id: "snow", re: /\bservice ?now\b/i, title: "ServiceNow connector", has: function (inv) { return connectorsOf(inv, /^ServiceNow/i); } },
    { id: "monitor", re: /\b(datadog|prometheus|new ?relic|dynatrace|splunk|appdynamics)\b/i, title: "Monitoring connector (for verification)", has: function (inv) { return USE.SRM(inv).items.map(function (n) { return { name: n }; }); } },
    { id: "sso", re: /\b(okta|saml|azure ad|entra|ping ?(identity|federate)?|onelogin|sso|ldap)\b/i, title: "SSO configured", has: function (inv) {
      if (!inv.auth) return null;
      return /SAML|LDAP|OAUTH/i.test(inv.auth.type || "") ? [{ name: inv.auth.type }] : [];
    } },
    { id: "terraform", re: /\b(terraform|opentofu|tofu)\b/i, title: "Terraform in Harness (IaCM workspaces or Terraform steps)", has: function (inv) {
      var w = list(inv.workspaces).map(function (x) { return { name: x.name }; });
      return w.concat(connectorsOf(inv, /Terraform/i));
    } },
    { id: "argo", re: /\bargo ?cd|argo\b/i, title: "GitOps agent (Argo CD)", has: function (inv) { return inv.gitopsAgents == null ? null : list(inv.gitopsAgents); } },
    { id: "helm", re: /\bhelm\b/i, title: "Helm repo connector or Helm services", has: function (inv) {
      return connectorsOf(inv, /Helm|OciHelm/i).concat(list(inv.services).filter(function (x) { return /helm/i.test(x.deploymentType || ""); }));
    } }
  ];

  // Keywords a milestone title or module maps to, and the evidence that it is done.
  var MILESTONE_EVIDENCE = {
    CI: USE.CI, CD: USE.CD, GitOps: USE.GitOps, IaCM: USE.IaCM, STO: USE.STO, SCS: USE.SCS, CCM: USE.CCM, SRM: USE.SRM,
    PL: function (inv) { return { n: list(inv.connectors).length + list(inv.delegates).length, what: plural(list(inv.delegates).length, "delegate") + ", " + plural(list(inv.connectors).length, "connector") }; }
  };

  // ------------------------------------------------------------- compare
  function compare(inv, plan, opts) {
    inv = inv || {}; plan = plan || {}; opts = opts || {};
    var now = opts.now instanceof Date ? opts.now : new Date();
    var rows = [], seen = {};
    function add(r) {
      if (seen[r.id]) return; seen[r.id] = true;
      r.expected = s(r.expected); r.found = s(r.found); r.detail = s(r.detail);
      rows.push(r);
    }
    var lic = licensed(inv);
    var pkg = list(plan.package && plan.package.modules).map(function (m) { return m.code; });
    var eng = plan.engagement || {};

    // 1. Package: every sold module is licensed and in use.
    pkg.forEach(function (code) {
      var use = (USE[code] || function () { return { unknown: true, what: "usage is not read" }; })(inv);
      var l = lic ? lic[code] : undefined;
      var licOk = l ? !/EXPIRED|INACTIVE/i.test(l.status || "") : false;
      var status, found;
      if (lic && !l) { status = "no"; found = "No " + code + " license on the account"; }
      else if (l && !licOk) { status = "no"; found = code + " license is " + String(l.status).toLowerCase(); }
      else if (use.unknown) { status = lic ? "unknown" : "unknown"; found = (l ? "Licensed. " : "") + "Can't tell usage: " + use.what; }
      else if (use.n > 0) { status = "yes"; found = (l ? "Licensed, " : "") + use.what + (use.items && use.items.length ? " (" + names(use.items, 3) + ")" : ""); }
      else { status = l || !lic ? "partial" : "no"; found = (l ? "Licensed but not used yet: " : "") + use.what; }
      var exp = l && l.expiry ? day(l.expiry) : null;
      if (exp && status !== "no") {
        var left = daysUntil(now, exp);
        if (left < 0) { status = "overdue"; found += ". License expired " + l.expiry; }
        else if (left <= 30) found += ". License expires in " + plural(left, "day");
      }
      add({ id: "pkg:" + code, area: "Package", title: code + " sold in the package", expected: "Licensed and in use", found: found, status: status });
    });

    // 2. Intake answers: what the customer told us vs what is configured.
    var answers = list(plan.answers);
    ANSWER_RULES.forEach(function (rule) {
      var hits = answers.filter(function (a) { return rule.re.test(a.answer || "") || (rule.re.test(a.question || "") && /\b(yes|y|true|we do|using)\b/i.test(a.answer || "")); });
      if (!hits.length) return;
      var have = rule.has(inv);
      var q = hits[0];
      var said = (q.module ? q.module + " · " : "") + s(q.question).replace(/\?$/, "") + ": “" + s(q.answer).slice(0, 80) + "”";
      var status, found;
      if (have == null) { status = "unknown"; found = "Not readable with this login"; }
      else if (have.length) { status = "yes"; found = plural(have.length, "found") .replace(/^(\d+) founds?/, "$1 found") + ": " + names(have.map(function (x) { return x.name || x.identifier || x.type; }), 3); }
      else { status = "no"; found = "Nothing configured yet"; }
      add({ id: "ans:" + rule.id, area: "Intake answers", title: rule.title, expected: said + (hits.length > 1 ? " (+" + (hits.length - 1) + " more answers)" : ""), found: found, status: status });
    });
    // Intake answers still blank: they block the build.
    var blanks = answers.filter(function (a) { return !s(a.answer) || /^(tbd|unknown|\?+|n\/a|-)$/i.test(s(a.answer)); });
    if (blanks.length) add({ id: "ans:blank", area: "Intake answers", title: "Intake questions still unanswered", expected: "Every intake question answered", found: plural(blanks.length, "question") + " open: " + names(blanks.map(function (a) { return a.question; }), 3), status: "partial" });

    // 3. Milestones: due date, state, and whether the account shows the work.
    list(plan.milestones).forEach(function (m) {
      var due = day(m.dueDate), done = m.status === "completed";
      var mod = m.module || "";
      var ev = MILESTONE_EVIDENCE[mod] ? MILESTONE_EVIDENCE[mod](inv) : null;
      var parts = [], status;
      if (ev && !ev.unknown) parts.push("Account shows " + ev.what);
      if (m.percentComplete != null) parts.push(m.percentComplete + "% in Kantata");
      if (m.hoursBudget) parts.push((m.hoursLogged || 0) + "/" + m.hoursBudget + "h used");
      if (done) status = ev && !ev.unknown && !ev.n ? "partial" : "yes";
      else if (due && daysUntil(now, due) < 0) status = "overdue";
      else if (ev && !ev.unknown) status = ev.n ? "partial" : "no";
      else status = "unknown";
      var dueText = "";
      if (due) {
        var left = daysUntil(now, due);
        dueText = left < 0 ? "Due " + m.dueDate + ": " + plural(-left, "day") + " past" : left === 0 ? "Due today" : "Due " + m.dueDate + " (in " + plural(left, "day") + ")";
      }
      var detail = done && ev && !ev.unknown && !ev.n ? "Marked complete but the account shows no " + mod + " work. Check the milestone." : "";
      if (m.hoursBudget && m.hoursLogged > m.hoursBudget) detail = (detail ? detail + " " : "") + "Over budget by " + (m.hoursLogged - m.hoursBudget) + "h.";
      add({ id: "ms:" + m.id, area: "Milestones", title: m.title, expected: (done ? "Complete" : "Complete by " + (m.dueDate || "?")) + (mod ? " · " + mod : ""), found: [done ? "Completed" : (m.status || "not started").replace(/_/g, " ")].concat(parts).join(" · "), status: status, due: dueText, detail: detail, milestoneId: m.id });
    });

    // 4. Engagement window.
    var sd = day(eng.startDate), ed = day(eng.endDate);
    if (ed) {
      var left = daysUntil(now, ed);
      var msAll = list(plan.milestones), done = msAll.filter(function (m) { return m.status === "completed"; }).length;
      var used = sd && ed > sd ? Math.max(0, Math.min(1, (now - sd) / (ed - sd))) : null;
      var st = left < 0 ? (done < msAll.length ? "overdue" : "yes") : used != null && msAll.length && used - done / msAll.length > 0.25 ? "partial" : "yes";
      add({ id: "eng:window", area: "Engagement", title: "Engagement on track for its end date", expected: "All milestones done by " + eng.endDate, found: (msAll.length ? done + "/" + msAll.length + " milestones complete" : "No milestones") + (used != null ? " · " + Math.round(used * 100) + "% of the time used" : ""), status: st, due: left < 0 ? "Ended " + plural(-left, "day") + " ago" : "Ends in " + plural(left, "day") });
    }

    // 5. Commitments pack (exact structure promised in HArc).
    list(opts.commitmentResults).forEach(function (r) {
      var map = { matches: "yes", drifted: "partial", not_built: "no", unverifiable: "unknown" };
      var bits = [];
      if (r.actual) bits.push(r.actual);
      if (list(r.missing).length) bits.push("Not built: " + names(r.missing, 4));
      if (list(r.offenders).length) bits.push("Not following it: " + names(r.offenders, 4));
      add({ id: "cm:" + r.id, area: "Commitments", title: r.title, expected: r.expected, found: bits.join(" · "), status: map[r.status] || "unknown", detail: r.note || "" });
    });

    // 6. Health: things that will bite on the next call.
    if (inv.delegates) {
      var dl = list(inv.delegates), down = dl.filter(function (d) { return d.connected === false; });
      add({ id: "h:delegates", area: "Health", title: "Delegates connected", expected: "At least one connected delegate, none down", found: dl.length ? (dl.length - down.length) + "/" + dl.length + " connected" + (down.length ? " · down: " + names(down.map(function (d) { return d.name; }), 3) : "") : "No delegates", status: !dl.length ? "no" : down.length ? (down.length === dl.length ? "no" : "partial") : "yes", kb: "account_delegates", guide: "s5" });
    }
    if (inv.connectors) {
      var bad = list(inv.connectors).filter(function (c) { return /FAIL/i.test(c.status || ""); });
      add({ id: "h:connectors", area: "Health", title: "Connectors passing their test", expected: "No failing connectors", found: bad.length ? plural(bad.length, "failing") .replace("failings", "failing") + ": " + names(bad.map(function (c) { return c.name + " (" + c.type + ")"; }), 3) : plural(list(inv.connectors).length, "connector") + ", none failing", status: bad.length ? "partial" : "yes" });
    }
    if (inv.pipelines && list(inv.pipelines).length) {
      var ran = list(inv.pipelines).filter(function (p) { return p.lastStatus; });
      var failed = ran.filter(function (p) { return /FAIL|ABORT|ERROR|EXPIRED/i.test(p.lastStatus); });
      if (ran.length) add({ id: "h:pipelines", area: "Health", title: "Pipelines green on their last run", expected: "Last run succeeded", found: (ran.length - failed.length) + "/" + ran.length + " green" + (failed.length ? " · failing: " + names(failed.map(function (p) { return p.name; }), 3) : ""), status: !failed.length ? "yes" : failed.length > ran.length / 2 ? "no" : "partial" });
    }

    // 7. Best practice baseline for the modules sold (each links to the KB).
    // Templates, OPA and freeze windows are scored by the CIS rows below (5.2, 6.1, 8.1).
    if (inv.serviceAccounts) bp("bp:sa", "Service accounts for automation", inv.serviceAccounts, "", "service accounts");
    function bp(id, title, arr, kb, word) {
      if (arr == null) return add({ id: id, area: "Best practice", title: title, expected: "In place", found: "Not readable with this login", status: "unknown", kb: kb });
      add({ id: id, area: "Best practice", title: title, expected: "In place", found: arr.length ? plural(arr.length, word.replace(/s$/, "")) + ": " + names(arr.map(function (x) { return x.name || x.identifier; }), 3) : "None yet", status: arr.length ? "yes" : "no", kb: kb });
    }

    // 8. Security baseline (CIS checks from harness-cis-benchmark).
    var cis = root.HACIS || (typeof require === "function" ? require("./cis-checks.js") : null);
    var cisRows = cis && opts.cis !== false ? cis.run(inv) : [];
    var CIS_KB = { "cis:5.2": "pipeline_templates", "cis:6.1": "gr_opa_policies", "cis:8.1": "gr_freeze_windows", "cis:4.1": "account_delegates" };
    cisRows.forEach(function (r) { if (CIS_KB[r.id]) r.kb = CIS_KB[r.id]; add(r); });

    rows.forEach(function (r) { if (!r.guide && GUIDE[r.id.split(":")[0]]) r.guide = GUIDE[r.id.split(":")[0]]; });
    rows.sort(function (a, b) { return order(a) - order(b); });
    return { rows: rows, summary: summarize(rows), cisScore: cis ? cis.score(cisRows) : null, errors: inv.errors || {} };
  }
  var AREAS = ["Milestones", "Engagement", "Package", "Intake answers", "Commitments", "Health", "Security (CIS)", "Best practice"];
  // Section of the bundled architecture guide (guide/architecture.html) to open for each kind of row.
  var GUIDE = { pkg: "s16", ans: "s14", ms: "s28", eng: "s28", cm: "s3", h: "s11", bp: "s10" };
  function order(r) { return AREAS.indexOf(r.area) * 10 + STATUS.indexOf(r.status); }

  function summarize(rows) {
    var out = { total: rows.length, yes: 0, no: 0, partial: 0, unknown: 0, overdue: 0 };
    rows.forEach(function (r) { out[r.status]++; });
    return out;
  }

  function diff(prev, rows) {
    var byId = {}; list(prev).forEach(function (r) { byId[r.id] = r; });
    var out = [];
    rows.forEach(function (r) {
      var p = byId[r.id];
      if (!p) out.push({ id: r.id, title: r.title, from: "", to: r.status });
      else if (p.status !== r.status) out.push({ id: r.id, title: r.title, from: p.status, to: r.status });
    });
    return out;
  }

  // Lines worth putting on the next agenda: everything not "yes".
  function toAgenda(rows) {
    return rows.filter(function (r) { return r.status === "no" || r.status === "overdue" || r.status === "partial"; }).slice(0, 8).map(function (r) {
      return { title: (r.status === "overdue" ? "Overdue: " : "") + r.title, why: r.found, kb: r.kb || "" };
    });
  }

  function toMarkdown(result, ctx) {
    ctx = ctx || {};
    var sm = result.summary;
    var out = ["# Discover: " + (ctx.customer || ctx.account || "account"), "Account " + (ctx.account || "?") + " · " + (ctx.at || "") + " · read-only", "",
      sm.yes + " yes · " + sm.partial + " partly · " + sm.no + " no · " + sm.overdue + " overdue · " + sm.unknown + " can't tell", ""];
    var area = "";
    result.rows.forEach(function (r) {
      if (r.area !== area) { area = r.area; out.push("## " + area); }
      out.push("- **" + LABEL[r.status] + "** · " + r.title + (r.due ? " · " + r.due : ""));
      if (r.expected) out.push("  - Expected: " + r.expected);
      if (r.found) out.push("  - Found: " + r.found);
      if (r.detail) out.push("  - " + r.detail);
      if (r.fix && r.status !== "yes") out.push("  - Fix: " + r.fix);
    });
    return out.join("\n") + "\n";
  }

  var api = { STATUS: STATUS, LABEL: LABEL, AREAS: AREAS, ANSWER_RULES: ANSWER_RULES, compare: compare, diff: diff, summarize: summarize, toAgenda: toAgenda, toMarkdown: toMarkdown };
  root.HADiscover = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
