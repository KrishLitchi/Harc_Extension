// CIS-style security baseline for a Harness account, ported from the harness-cis-benchmark
// CLI (same check ids and levels) and run on the inventory discover-reader.js collects.
// Only checks the inventory can actually answer are scored; the rest say "Can't tell"
// instead of passing by default.
//
//   HACIS.run(inventory) -> [{ id, area, title, level, expected, found, status, fix, guide }]
//
// level: 3 = critical, 2 = important, 1 = hygiene (as in the CLI).
(function (root) {
  "use strict";

  function list(a) { return Array.isArray(a) ? a : []; }
  function pct(n, d) { return d ? Math.round(n / d * 100) : 0; }
  function names(a, n) { a = list(a); n = n || 3; return a.slice(0, n).join(", ") + (a.length > n ? " +" + (a.length - n) : ""); }

  var EXTERNAL_SM = /^(Vault|AwsSecretManager|AwsKms|AzureKeyVault|GcpSecretManager|GcpKms|CustomSecretManager)$/i;

  // Each check returns { status, found } or null when the inventory has nothing to go on.
  var CHECKS = [
    { id: "1.1", level: 3, title: "SSO enforced for login", expected: "SAML, OAuth or LDAP login, not username + password only", guide: "s3",
      fix: "Account Settings → Authentication: configure SAML (Okta / Entra ID) and switch the login method to it.",
      run: function (inv) {
        if (!inv.auth) return null;
        var m = inv.auth.mechanism || "UNKNOWN";
        return { status: m === "USER_PASSWORD" ? "no" : m === "UNKNOWN" ? "unknown" : "yes", found: "Login method: " + m.replace(/_/g, " ").toLowerCase() };
      } },
    { id: "1.2", level: 2, title: "Two-factor enforced for password logins", expected: "2FA enforced for every user", guide: "s3",
      fix: "Account Settings → Authentication → enable Enforce two-factor authentication.",
      run: function (inv) {
        if (!inv.auth || inv.auth.twoFactor == null) return null;
        if (inv.auth.mechanism && inv.auth.mechanism !== "USER_PASSWORD" && !inv.auth.twoFactor) return { status: "partial", found: "SSO is primary, but password login has no 2FA" };
        return { status: inv.auth.twoFactor ? "yes" : "no", found: inv.auth.twoFactor ? "2FA enforced" : "2FA not enforced" };
      } },
    { id: "1.3", level: 2, title: "User lockout policy on", expected: "Lock accounts after repeated failed logins", guide: "s3",
      fix: "Account Settings → Authentication → Password policies → enable lockout after failed attempts.",
      run: function (inv) { return inv.auth && inv.auth.lockout != null ? { status: inv.auth.lockout ? "yes" : "no", found: inv.auth.lockout ? "Lockout on" : "Lockout off" } : null; } },
    { id: "1.4", level: 1, title: "Password expiry policy on", expected: "Passwords expire", guide: "s3",
      fix: "Account Settings → Authentication → Password policies → enable expiration.",
      run: function (inv) { return inv.auth && inv.auth.pwExpiry != null ? { status: inv.auth.pwExpiry ? "yes" : "no", found: inv.auth.pwExpiry ? "Expiry on" : "Expiry off" } : null; } },
    { id: "1.5", level: 1, title: "Password strength policy on", expected: "Minimum length and complexity enforced", guide: "s3",
      fix: "Account Settings → Authentication → Password policies → enable strength requirements.",
      run: function (inv) { return inv.auth && inv.auth.pwStrength != null ? { status: inv.auth.pwStrength ? "yes" : "no", found: inv.auth.pwStrength ? "Strength rules on" : "Strength rules off" } : null; } },
    { id: "1.8", level: 1, title: "Session timeout set", expected: "Idle sessions end within 60 minutes", guide: "s3",
      fix: "Account Settings → Authentication → Session inactivity timeout: 60 minutes or less.",
      run: function (inv) {
        if (!inv.auth || inv.auth.sessionTimeout == null) return null;
        var t = +inv.auth.sessionTimeout;
        return { status: t > 0 && t <= 60 ? "yes" : t > 0 ? "partial" : "no", found: t ? "Timeout " + t + " min" : "No timeout" };
      } },
    { id: "2.1", level: 2, title: "Roles granted to groups, not users", expected: "No role bound directly to a user", guide: "s10",
      fix: "Move each direct user binding onto a user group, then remove the user binding.",
      run: function (inv) {
        if (!inv.roleAssignments) return null;
        var d = inv.roleAssignments.filter(function (r) { return r.principalType === "USER"; });
        return { status: d.length ? "no" : "yes", found: d.length ? d.length + " direct user binding" + (d.length > 1 ? "s" : "") + ": " + names(d.map(function (r) { return r.principal; })) : "All bindings go through groups or service accounts" };
      } },
    { id: "2.2", level: 2, title: "Service account tokens expire", expected: "Every token has an expiry", guide: "s9",
      fix: "Rotate long-lived tokens: create a replacement with an expiry, update its users, delete the old one.",
      run: function (inv) {
        if (!inv.tokens) return null;
        if (!inv.tokens.length) return { status: "yes", found: "No service account tokens" };
        var n = inv.tokens.filter(function (t) { return !t.expiry; });
        return { status: n.length ? "no" : "yes", found: n.length + "/" + inv.tokens.length + " tokens never expire" + (n.length ? ": " + names(n.map(function (t) { return t.name; })) : "") };
      } },
    { id: "2.3", level: 2, title: "Account admins kept to 3 or fewer", expected: "≤ 3 Account Admin bindings", guide: "s3",
      fix: "Give day-to-day admins a narrower custom role and keep Account Admin for break-glass.",
      run: function (inv) {
        if (!inv.roleAssignments) return null;
        var a = inv.roleAssignments.filter(function (r) { return r.role === "_account_admin" && r.scope === "account"; });
        return { status: a.length <= 3 ? "yes" : "no", found: a.length + " Account Admin binding" + (a.length === 1 ? "" : "s") + (a.length ? ": " + names(a.map(function (r) { return r.principal; })) : "") };
      } },
    { id: "2.5", level: 1, title: "Custom roles used for least privilege", expected: "At least one custom role", guide: "s10",
      fix: "Create a custom role per persona (pipeline executor, viewer, approver) instead of reusing Admin.",
      run: function (inv) {
        if (!inv.roles) return null;
        var c = inv.roles.filter(function (r) { return !r.managed; });
        return { status: c.length ? "yes" : "partial", found: c.length + " custom, " + (inv.roles.length - c.length) + " built-in" };
      } },
    { id: "2.6", level: 2, title: "Few principals with All Resources", expected: "Fewer than 5 bindings on All Resources", guide: "s10",
      fix: "Bind roles to scoped resource groups (per org or per environment type) instead of All Resources.",
      run: function (inv) {
        if (!inv.roleAssignments) return null;
        var b = inv.roleAssignments.filter(function (r) { return /^_all_(account_level_)?resources/.test(r.resourceGroup || "") && r.role !== "_account_viewer" && !/viewer/i.test(r.role || ""); });
        return { status: b.length < 5 ? "yes" : b.length < 15 ? "partial" : "no", found: b.length + " non-viewer binding" + (b.length === 1 ? "" : "s") + " on All Resources" };
      } },
    { id: "3.1", level: 2, title: "External secret manager configured", expected: "Vault, AWS, Azure or GCP secret manager, not only the built-in one", guide: "s9",
      fix: "Add a Vault / cloud secret manager connector and make it the default for new secrets.",
      run: function (inv) {
        if (!inv.connectors) return null;
        var e = inv.connectors.filter(function (c) { return EXTERNAL_SM.test(c.type || ""); });
        return { status: e.length ? "yes" : "no", found: e.length ? names(e.map(function (c) { return c.name + " (" + c.type + ")"; })) : "Only Harness built-in secret manager" };
      } },
    { id: "3.2", level: 1, title: "Connectors scoped below account", expected: "Most connectors at org or project scope", guide: "s10",
      fix: "Keep shared infra (cloud, secret managers) at account; move team connectors to their org or project.",
      run: function (inv) {
        var c = list(inv.connectors); if (!inv.connectors || !c.length) return null;
        var a = c.filter(function (x) { return x.scope === "account"; }).length, p = pct(a, c.length);
        return { status: p <= 60 ? "yes" : p <= 85 ? "partial" : "no", found: a + "/" + c.length + " connectors at account scope (" + p + "%)" };
      } },
    { id: "3.4", level: 1, title: "Secrets scoped below account", expected: "Most secrets at org or project scope", guide: "s9",
      fix: "Move team-owned secrets to the project that uses them so project RBAC protects them.",
      run: function (inv) {
        var s = list(inv.secrets); if (!inv.secrets || !s.length) return null;
        var a = s.filter(function (x) { return x.scope === "account"; }).length, p = pct(a, s.length);
        return { status: p <= 60 ? "yes" : p <= 85 ? "partial" : "no", found: a + "/" + s.length + " secrets at account scope (" + p + "%)" };
      } },
    { id: "4.1", level: 3, title: "Delegates deployed and connected", expected: "At least one connected delegate", guide: "s5",
      fix: "Install a delegate (Helm) in the customer's network and check it heartbeats.",
      run: function (inv) {
        if (!inv.delegates) return null;
        var c = inv.delegates.filter(function (d) { return d.connected; }).length;
        return { status: c ? "yes" : "no", found: inv.delegates.length + " delegate" + (inv.delegates.length === 1 ? "" : "s") + ", " + c + " connected" };
      } },
    { id: "4.2", level: 1, title: "Delegate selectors / tags set", expected: "Most delegates tagged for targeting", guide: "s5",
      fix: "Add tags per environment or network zone and use delegate selectors on connectors and steps.",
      run: function (inv) {
        var d = list(inv.delegates); if (!inv.delegates || !d.length) return null;
        var t = d.filter(function (x) { return list(x.tags).length; }).length;
        return { status: t / d.length >= 0.5 ? "yes" : t ? "partial" : "no", found: t + "/" + d.length + " delegates tagged" };
      } },
    { id: "4.3", level: 2, title: "Delegates redundant (HA)", expected: "2+ replicas or delegates", guide: "s27",
      fix: "Run the delegate with at least 2 replicas (Helm replicaCount) per network zone.",
      run: function (inv) {
        var d = list(inv.delegates); if (!inv.delegates) return null;
        var replicas = d.reduce(function (n, x) { return n + Math.max(1, +x.instances || 1); }, 0);
        return { status: replicas >= 2 ? "yes" : "no", found: replicas + " delegate instance" + (replicas === 1 ? "" : "s") };
      } },
    { id: "5.1", level: 2, title: "Pipelines stored in Git", expected: "70%+ of pipelines remote (Git Experience)", guide: "s10",
      fix: "Move pipelines to Git Experience (remote) so changes are reviewed and versioned.",
      run: function (inv) {
        var p = list(inv.pipelines); if (!inv.pipelines || !p.length) return null;
        var r = p.filter(function (x) { return x.storeType === "REMOTE"; }).length, q = pct(r, p.length);
        return { status: q >= 70 ? "yes" : r ? "partial" : "no", found: r + "/" + p.length + " pipelines in Git (" + q + "%)" };
      } },
    { id: "5.2", level: 1, title: "Templates used for reuse", expected: "Stage or step templates in use", guide: "s10",
      fix: "Template the stage, not the pipeline: start with one build stage and one deploy stage template.",
      run: function (inv) {
        if (!inv.templates) return null;
        return { status: inv.templates.length ? "yes" : "no", found: inv.templates.length ? inv.templates.length + " template" + (inv.templates.length === 1 ? "" : "s") + ": " + names(inv.templates.map(function (t) { return t.name; })) : "No templates" };
      } },
    { id: "6.1", level: 2, title: "Governance policy sets enforced", expected: "At least one enabled OPA policy set", guide: "s10",
      fix: "Start with a warn-only policy set on pipeline save (e.g. require approval before prod), then enforce.",
      run: function (inv) {
        if (!inv.policySets) return null;
        var on = inv.policySets.filter(function (p) { return p.enabled; }).length;
        return { status: on ? "yes" : inv.policySets.length ? "partial" : "no", found: inv.policySets.length + " policy set" + (inv.policySets.length === 1 ? "" : "s") + ", " + on + " enabled" };
      } },
    { id: "6.2", level: 1, title: "Custom resource groups defined", expected: "Resource groups narrower than All Resources", guide: "s3",
      fix: "Create resource groups per environment type (prod vs non-prod) and bind roles to them.",
      run: function (inv) {
        if (!inv.resourceGroups) return null;
        var c = inv.resourceGroups.filter(function (r) { return !r.managed; }).length;
        return { status: c ? "yes" : "no", found: c + " custom, " + (inv.resourceGroups.length - c) + " built-in" };
      } },
    { id: "8.1", level: 2, title: "Deployment freeze windows set", expected: "A freeze window for production", guide: "s18",
      fix: "Add an account-level freeze for production during change-freeze periods.",
      run: function (inv) {
        if (!inv.freezes) return null;
        var on = inv.freezes.filter(function (f) { return /ENABLED/i.test(f.status || ""); }).length;
        return { status: inv.freezes.length ? "yes" : "no", found: inv.freezes.length + " freeze window" + (inv.freezes.length === 1 ? "" : "s") + ", " + on + " enabled" };
      } },
    { id: "10.3", level: 2, title: "Prod and non-prod environments separated", expected: "Both Production and PreProduction environments", guide: "s8",
      fix: "Mark prod environments as Production so RBAC, freezes and policies can target them.",
      run: function (inv) {
        var e = list(inv.environments); if (!inv.environments || !e.length) return null;
        var prod = e.filter(function (x) { return x.type === "Production"; }).length;
        return { status: prod && prod < e.length ? "yes" : "partial", found: prod + " Production, " + (e.length - prod) + " PreProduction" };
      } }
  ];

  function run(inv) {
    inv = inv || {};
    return CHECKS.map(function (c) {
      var r = null;
      try { r = c.run(inv); } catch (e) { r = null; }
      return {
        id: "cis:" + c.id, area: "Security (CIS)", title: "CIS " + c.id + " · " + c.title, level: c.level,
        expected: c.expected, found: r ? r.found : "Not readable with this login", status: r ? r.status : "unknown",
        fix: c.fix, guide: c.guide
      };
    });
  }

  function score(rows) {
    var w = 0, got = 0;
    rows.forEach(function (r) {
      if (r.status === "unknown") return;
      w += r.level; got += r.status === "yes" ? r.level : r.status === "partial" ? r.level / 2 : 0;
    });
    return w ? Math.round(got / w * 100) : null;
  }

  var api = { CHECKS: CHECKS, run: run, score: score };
  root.HACIS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
