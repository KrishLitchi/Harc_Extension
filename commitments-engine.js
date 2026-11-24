// Harness Enterprise Advisor — Commitments engine (pure logic, no DOM, no network).
//
// Takes a Commitments Pack (confirmed, structured answers exported from HArc) and a snapshot
// of live account state, and says for each commitment whether the account matches, has drifted,
// is not built yet, or cannot be verified with the current read-only login.
(function (root) {
  "use strict";

  var SCHEMA = "harc.commitments/1";
  var STATUS = { MATCH: "matches", DRIFT: "drifted", NOT_BUILT: "not_built", UNVERIFIABLE: "unverifiable" };
  var MAX_COMMITMENTS = 200;

  // kind -> which slice of account state it reads.
  var KINDS = {
    org_naming: "orgs",
    orgs_expected: "orgs",
    org_count_max: "orgs",
    project_naming: "projects",
    projects_expected: "projects",
    user_group_naming: "userGroups",
    user_groups_expected: "userGroups",
    custom_roles_expected: "roles"
  };

  var NOUN = {
    org_naming: "organization", orgs_expected: "organization", org_count_max: "organization",
    project_naming: "project", projects_expected: "project",
    user_group_naming: "user group", user_groups_expected: "user group",
    custom_roles_expected: "custom role"
  };

  function str(v, max) {
    if (v == null) return "";
    v = String(v);
    return v.length > max ? v.slice(0, max) : v;
  }

  // Patterns are matched against the WHOLE value. Authors do not need ^ and $.
  function compilePattern(p) {
    if (typeof p !== "string" || !p) return { error: "pattern is empty" };
    if (p.length > 200) return { error: "pattern is longer than 200 characters" };
    if (/\([^)]*[+*][^)]*\)[+*{]/.test(p)) return { error: "pattern has a nested quantifier" };
    try { return { re: new RegExp("^(?:" + p + ")$") }; }
    catch (e) { return { error: "invalid pattern: " + e.message }; }
  }

  function isStringArray(a) {
    return Array.isArray(a) && a.length > 0 && a.length <= 500 && a.every(function (x) { return typeof x === "string" && x; });
  }

  function validateRule(c) {
    var r = c.rule;
    if (!r || typeof r !== "object") return "rule is missing";
    switch (c.kind) {
      case "org_naming": case "project_naming": case "user_group_naming":
        var p = compilePattern(r.pattern);
        if (p.error) return p.error;
        if (r.field != null && r.field !== "identifier" && r.field !== "name") return 'field must be "identifier" or "name"';
        return null;
      case "orgs_expected": case "projects_expected": case "user_groups_expected": case "custom_roles_expected":
        if (!isStringArray(r.identifiers)) return "identifiers must be a non-empty list of strings";
        if (c.kind === "projects_expected" && !(c.scope && typeof c.scope.org === "string" && c.scope.org))
          return "projects_expected needs scope.org";
        return null;
      case "org_count_max":
        return typeof r.max === "number" && r.max >= 0 && isFinite(r.max) ? null : "max must be a number";
    }
    return null;
  }

  // Returns { ok, pack, errors[] }. Invalid commitments are skipped and reported, never silently dropped.
  function validatePack(raw) {
    var errors = [];
    var data = raw;
    if (typeof raw === "string") {
      try { data = JSON.parse(raw); } catch (e) { return { ok: false, errors: ["Not valid JSON: " + e.message] }; }
    }
    if (!data || typeof data !== "object") return { ok: false, errors: ["Pack must be a JSON object."] };
    if (data.schema !== SCHEMA) return { ok: false, errors: ['Unsupported schema. Expected "' + SCHEMA + '".'] };
    if (!Array.isArray(data.commitments) || !data.commitments.length) return { ok: false, errors: ["Pack has no commitments."] };
    if (data.commitments.length > MAX_COMMITMENTS) return { ok: false, errors: ["Pack has more than " + MAX_COMMITMENTS + " commitments."] };

    var eng = data.engagement && typeof data.engagement === "object" ? data.engagement : {};
    var seen = {};
    var good = [];
    data.commitments.forEach(function (c, i) {
      var label = "Commitment " + (c && c.id ? c.id : "#" + (i + 1));
      if (!c || typeof c !== "object") { errors.push(label + ": not an object"); return; }
      if (typeof c.id !== "string" || !c.id) { errors.push(label + ": id is missing"); return; }
      if (seen[c.id]) { errors.push(label + ": duplicate id"); return; }
      if (!KINDS[c.kind]) { errors.push(label + ': unknown kind "' + str(c.kind, 40) + '"'); return; }
      var bad = validateRule(c);
      if (bad) { errors.push(label + ": " + bad); return; }
      seen[c.id] = true;
      var s = c.source && typeof c.source === "object" ? c.source : {};
      good.push({
        id: str(c.id, 80),
        kind: c.kind,
        title: str(c.title || c.id, 200),
        scope: c.scope && typeof c.scope.org === "string" ? { org: str(c.scope.org, 128) } : null,
        rule: c.rule,
        internalNote: str(c.internalNote, 1000),
        source: {
          module: str(s.module, 40), questionId: str(s.questionId, 120),
          answer: str(s.answer, 2000), confirmedBy: str(s.confirmedBy, 120), confirmedAt: str(s.confirmedAt, 40)
        }
      });
    });
    if (!good.length) return { ok: false, errors: errors.length ? errors : ["No valid commitments."] };
    return {
      ok: true,
      errors: errors,
      pack: {
        schema: SCHEMA,
        engagement: {
          customer: str(eng.customer, 200), harnessAccountId: str(eng.harnessAccountId, 128),
          harcEngagementId: str(eng.harcEngagementId, 128), exportedAt: str(eng.exportedAt, 40)
        },
        commitments: good
      }
    };
  }

  function ignored(kind, id, rule) {
    if (Array.isArray(rule.ignore) && rule.ignore.indexOf(id) >= 0) return true;
    if (kind === "org_naming" || kind === "orgs_expected" || kind === "org_count_max") return id === "default";
    if (kind === "project_naming" || kind === "projects_expected") return id === "default_project";
    return id.charAt(0) === "_"; // built-in user groups and roles
  }

  function labelOf(kind, it) {
    if (kind === "project_naming" || kind === "projects_expected") return (it.orgIdentifier ? it.orgIdentifier + "/" : "") + it.identifier;
    if (kind === "user_group_naming" || kind === "user_groups_expected")
      return (it.orgIdentifier ? it.orgIdentifier + "/" : "") + (it.projectIdentifier ? it.projectIdentifier + "/" : "") + it.identifier;
    return it.identifier;
  }

  function newResult(c) {
    return {
      id: c.id, kind: c.kind, title: c.title, status: STATUS.UNVERIFIABLE,
      expected: "", actual: "", offenders: [], missing: [], extra: [], note: "",
      talkingPoint: "", internalNote: c.internalNote, source: c.source
    };
  }

  function namingCheck(c, items, res) {
    var re = compilePattern(c.rule.pattern).re;
    var field = c.rule.field === "name" ? "name" : "identifier";
    var noun = NOUN[c.kind];
    var checked = items.filter(function (it) { return !ignored(c.kind, it.identifier, c.rule); });
    res.expected = "Every " + noun + " " + field + " matches " + c.rule.pattern + (c.rule.example ? " (e.g. " + c.rule.example + ")" : "");
    if (!checked.length) { res.status = STATUS.NOT_BUILT; res.actual = "No " + noun + "s yet"; return; }
    res.offenders = checked.filter(function (it) { return !re.test(String(it[field] == null ? "" : it[field])); })
      .map(function (it) { return labelOf(c.kind, it); });
    res.actual = (checked.length - res.offenders.length) + " of " + checked.length + " follow the pattern";
    res.status = res.offenders.length ? STATUS.DRIFT : STATUS.MATCH;
  }

  function expectedCheck(c, items, res) {
    var noun = NOUN[c.kind];
    var want = c.rule.identifiers;
    var have = {};
    items.forEach(function (it) { have[it.identifier] = true; });
    res.missing = want.filter(function (id) { return !have[id]; });
    res.extra = items.filter(function (it) { return !ignored(c.kind, it.identifier, c.rule) && want.indexOf(it.identifier) < 0; })
      .map(function (it) { return labelOf(c.kind, it); });
    var strict = c.rule.allowAdditional === false;
    res.expected = "Expected " + noun + "s: " + want.join(", ") + (strict ? " (and no others)" : "");
    res.actual = (want.length - res.missing.length) + " of " + want.length + " exist";
    if (strict && res.extra.length) res.status = STATUS.DRIFT;
    else if (res.missing.length === want.length) res.status = STATUS.NOT_BUILT;
    else if (res.missing.length) { res.status = STATUS.NOT_BUILT; res.note = "Partly built: " + res.actual + "."; }
    else res.status = STATUS.MATCH;
  }

  function countCheck(c, items, res) {
    var n = items.filter(function (it) { return !ignored(c.kind, it.identifier, c.rule); }).length;
    res.expected = "At most " + c.rule.max + " organization" + (c.rule.max === 1 ? "" : "s");
    res.actual = n + " organization" + (n === 1 ? "" : "s");
    res.status = n === 0 ? STATUS.NOT_BUILT : n > c.rule.max ? STATUS.DRIFT : STATUS.MATCH;
  }

  function talkingPoint(c, res) {
    if (res.status === STATUS.MATCH) return "";
    var when = c.source.confirmedAt ? " on " + c.source.confirmedAt : "";
    var said = c.source.answer ? 'We recorded' + when + ': "' + c.source.answer.replace(/[.\s]+$/, "") + '". ' : "We agreed" + when + " that: " + res.expected + ". ";
    if (res.status === STATUS.DRIFT) {
      var what = res.offenders.length ? res.offenders.length + (res.offenders.length === 1 ? " does" : " do") + " not follow it (" + res.offenders.slice(0, 3).join(", ") + (res.offenders.length > 3 ? ", …" : "") + ")."
        : res.extra.length ? res.extra.length + (res.extra.length === 1 ? " exists" : " exist") + " that " + (res.extra.length === 1 ? "was" : "were") + " not planned (" + res.extra.slice(0, 3).join(", ") + (res.extra.length > 3 ? ", …" : "") + ")."
        : "The account is now at " + res.actual + ".";
      return said + "Today " + what + " Has the plan changed, or should we bring the account back in line?";
    }
    if (res.status === STATUS.NOT_BUILT) return said + "That is not built yet" + (res.note ? " (" + res.note + ")" : "") + ". Is it still the plan, and when do we expect it?";
    return "";
  }

  function evalOne(c, state) {
    var res = newResult(c);
    var key = KINDS[c.kind];
    var items = state && state[key];
    if (!items) {
      res.note = (state && state.errors && state.errors[key]) || "Not loaded.";
      res.expected = res.expected || "";
      return res;
    }
    if (c.scope && c.scope.org && (c.kind === "project_naming" || c.kind === "projects_expected")) {
      items = items.filter(function (it) { return it.orgIdentifier === c.scope.org; });
    }
    switch (c.kind) {
      case "org_naming": case "project_naming": case "user_group_naming": namingCheck(c, items, res); break;
      case "org_count_max": countCheck(c, items, res); break;
      default: expectedCheck(c, items, res);
    }
    if (key === "userGroups" || key === "roles") {
      var scopeNote = "Account-level " + (key === "roles" ? "roles" : "user groups") + " only.";
      res.note = res.note ? res.note + " " + scopeNote : scopeNote;
    }
    res.talkingPoint = talkingPoint(c, res);
    return res;
  }

  function evaluate(pack, state) {
    return pack.commitments.map(function (c) { return evalOne(c, state); });
  }

  function needs(pack) {
    var out = {};
    pack.commitments.forEach(function (c) { out[KINDS[c.kind]] = true; });
    return Object.keys(out);
  }

  function summarize(results) {
    var s = { total: results.length, matches: 0, drifted: 0, not_built: 0, unverifiable: 0 };
    results.forEach(function (r) { s[r.status]++; });
    return s;
  }

  var LABEL = { matches: "Matches", drifted: "Drifted", not_built: "Not yet built", unverifiable: "Can't verify (read-only)" };

  function toMarkdown(pack, results, ctx) {
    var s = summarize(results);
    var out = ["# Commitments check — " + (pack.engagement.customer || "customer"),
      "Account: " + ((ctx && ctx.account) || "?") + " · checked " + ((ctx && ctx.at) || "") + " · read-only", "",
      s.matches + " match · " + s.drifted + " drifted · " + s.not_built + " not yet built · " + s.unverifiable + " can't verify", ""];
    results.forEach(function (r) {
      out.push("## " + r.title + " — " + LABEL[r.status]);
      if (r.expected) out.push("- Expected: " + r.expected);
      if (r.actual) out.push("- Actual: " + r.actual);
      if (r.offenders.length) out.push("- Not following it: " + r.offenders.join(", "));
      if (r.missing.length) out.push("- Not built: " + r.missing.join(", "));
      if (r.extra.length) out.push("- Unplanned: " + r.extra.join(", "));
      if (r.note) out.push("- Note: " + r.note);
      out.push("");
    });
    return out.join("\n");
  }

  var api = {
    SCHEMA: SCHEMA, STATUS: STATUS, LABEL: LABEL, KINDS: KINDS,
    compilePattern: compilePattern, validatePack: validatePack, evaluate: evaluate,
    needs: needs, summarize: summarize, toMarkdown: toMarkdown
  };
  root.HACommit = root.HACommit || {};
  root.HACommit.engine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
