// Discover reader: runs in the Harness tab (MAIN world) and reads the whole account with the
// user's own session, the same way advisor.js and commitments-ui.js do (account id from the
// URL, token from the `token` cookie or localStorage). Read-only: GET list endpoints, plus
// POST only to the documented *list* endpoints that take a filter body. Nothing is created,
// changed or deleted.
//
// The side panel injects this file, then polls window.__haDiscover until state is "done":
//   { state: "running" | "done" | "error", step, done, total, inventory, error }
(function () {
  "use strict";
  if (window.__haDiscover && window.__haDiscover.state === "running") return;
  var RUN = window.__haDiscover = { state: "running", step: "Starting", done: 0, total: 0, startedAt: Date.now(), inventory: null, error: "" };

  function account() {
    var m = String(location.pathname || "").match(/\/account\/([^\/]+)/);
    return m ? m[1] : "";
  }
  function token() {
    var m = document.cookie.match(/(?:^|;\s*)token=([^;]+)/);
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
    try {
      var re = /^(token|auth|jwt|ngToken|accessToken|harness)/i;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && re.test(k)) {
          var v = localStorage.getItem(k);
          if (v && v.indexOf("eyJ") === 0 && v.length > 200) return v;
          if (v && v.indexOf('"eyJ') === 0) return v.replace(/^"|"$/g, "");
        }
      }
    } catch (e) {}
    return null;
  }

  var ACCT = account();
  // Read-only guard. GET may hit any of these; POST only the list endpoints.
  var GET_OK = /^\/(ng\/api\/(organizations|projects|user-groups|licenses\/account|authentication-settings|v2\/secrets|servicesV2|environmentsV2|serviceaccount|token\/aggregate|delegate-group-tags)|authz\/api\/(roles|roleassignments)|resourcegroup\/api\/v2\/resourcegroup|pm\/api\/v1\/policysets|iacm\/api\/orgs\/[^\/]+\/projects\/[^\/]+\/workspaces|gitops\/api\/v1\/agents)$/;
  var POST_OK = /^\/(ng\/api\/(connectors\/listV2|freeze\/list|delegate-setup\/listDelegates)|pipeline\/api\/pipelines\/list|template\/api\/templates\/list-metadata)$/;

  function call(method, path, params, body) {
    if (!(method === "GET" ? GET_OK : POST_OK).test(path)) return Promise.reject(new Error("Blocked: " + method + " " + path + " is not on the read-only allow-list"));
    var q = Object.assign({ accountIdentifier: ACCT, routingId: ACCT }, params || {});
    var qs = Object.keys(q).filter(function (k) { return q[k] != null && q[k] !== ""; }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(q[k]); }).join("&");
    var headers = { accept: "application/json, text/plain, */*" };
    var t = token();
    if (t) headers.authorization = "Bearer " + t;
    if (body) headers["content-type"] = "application/json";
    return fetch("/gateway" + path + "?" + qs, { method: method, credentials: "include", headers: headers, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      if (!r.ok) {
        var e = new Error(r.status === 401 || r.status === 403 ? "not allowed for this login (HTTP " + r.status + ")" : r.status === 404 ? "not available on this account" : "HTTP " + r.status);
        e.status = r.status; throw e;
      }
      return r.json();
    });
  }

  var PAGE = 100, MAX_PAGES = 5;
  function rowsOf(j) {
    if (Array.isArray(j)) return { rows: j, pages: 1 };
    var d = j && j.data !== undefined ? j.data : j;
    if (Array.isArray(d)) return { rows: d, pages: 1 };
    d = d || {};
    var rows = d.content || d.resource || d.items || d.agents || [];
    if (!Array.isArray(rows)) rows = [];
    return { rows: rows, pages: d.totalPages != null ? d.totalPages : d.pageCount != null ? d.pageCount : 1 };
  }
  function paged(method, path, params, body) {
    var all = [];
    function next(i) {
      var p = Object.assign({}, params, { pageIndex: i, pageSize: PAGE, page: i, size: PAGE, limit: PAGE });
      return call(method, path, p, body).then(function (j) {
        var r = rowsOf(j);
        all = all.concat(r.rows);
        if (!r.rows.length || i + 1 >= r.pages || i + 1 >= MAX_PAGES) return all;
        return next(i + 1);
      });
    }
    return next(0);
  }
  function pick(x, key) { return x && x[key] && typeof x[key] === "object" ? x[key] : x || {}; }
  function scopeOf(x) { return x.projectIdentifier ? "project" : x.orgIdentifier ? "org" : "account"; }

  // Run tasks with a concurrency cap and progress.
  function pool(tasks, n) {
    var i = 0, out = new Array(tasks.length);
    RUN.total += tasks.length;
    function worker() {
      if (i >= tasks.length) return Promise.resolve();
      var k = i++;
      return tasks[k]().then(function (v) { out[k] = v; }, function () { out[k] = null; }).then(function () { RUN.done++; return worker(); });
    }
    var ws = []; for (var w = 0; w < Math.min(n, tasks.length); w++) ws.push(worker());
    return Promise.all(ws).then(function () { return out; });
  }

  var inv = { account: ACCT, host: location.host, at: new Date().toISOString(), errors: {}, truncated: false };
  function fail(key) { return function (e) { inv.errors[key] = String((e && e.message) || e); return null; }; }
  function step(name) { RUN.step = name; }

  var MAX_PROJECTS = 80;

  function main() {
    if (!ACCT) throw new Error("Open a Harness page with /account/<id>/ in its address first.");
    step("Account structure");
    return Promise.all([
      paged("GET", "/ng/api/organizations").then(function (r) { return r.map(function (x) { x = pick(x, "organization"); return { identifier: x.identifier, name: x.name }; }); }, fail("orgs")),
      paged("GET", "/ng/api/projects").then(function (r) { return r.map(function (x) { x = pick(x, "project"); return { identifier: x.identifier, name: x.name, orgIdentifier: x.orgIdentifier, modules: x.modules || [] }; }); }, fail("projects")),
      paged("GET", "/ng/api/user-groups").then(function (r) { return r.map(function (x) { x = pick(x, "userGroupDTO"); return { identifier: x.identifier, name: x.name, users: (x.users || []).length, sso: !!x.ssoLinked }; }); }, fail("userGroups")),
      paged("GET", "/authz/api/roles").then(function (r) { return r.map(function (x) { var m = x.harnessManaged; x = pick(x, "role"); return { identifier: x.identifier, name: x.name, managed: !!m }; }); }, fail("roles")),
      call("GET", "/ng/api/licenses/account").then(licenses, fail("licenses")),
      call("GET", "/ng/api/authentication-settings").then(auth, fail("auth")),
      paged("GET", "/authz/api/roleassignments").then(function (r) { return r.map(function (x) { x = pick(x, "roleAssignment"); var p = x.principal || {}; return { principal: p.identifier, principalType: p.type, role: x.roleIdentifier, resourceGroup: x.resourceGroupIdentifier, scope: "account" }; }); }, fail("roleAssignments")),
      paged("GET", "/resourcegroup/api/v2/resourcegroup").then(function (r) { return r.map(function (x) { var m = x.harnessManaged; x = pick(x, "resourceGroup"); return { identifier: x.identifier, name: x.name, managed: !!m }; }); }, fail("resourceGroups")),
      call("GET", "/ng/api/serviceaccount").then(function (j) { return rowsOf(j).rows.map(function (x) { x = pick(x, "serviceAccount"); return { identifier: x.identifier, name: x.name }; }); }, fail("serviceAccounts")),
      paged("GET", "/ng/api/token/aggregate", { apiKeyType: "SERVICE_ACCOUNT" }).then(function (r) {
        var far = Date.now() + 5 * 365 * 86400000;
        return r.map(function (x) { x = pick(x, "token"); var v = +x.validTo || 0; return { name: x.name || x.identifier, expiry: v && v < far ? new Date(v).toISOString().slice(0, 10) : "" }; });
      }, fail("tokens")),
      delegates().catch(fail("delegates")),
      paged("GET", "/gitops/api/v1/agents").then(function (r) { return r.map(function (x) { return { name: x.name || x.identifier, health: x.health && x.health.harnessGitopsAgent && x.health.harnessGitopsAgent.status }; }); }, fail("gitopsAgents"))
    ]).then(function (r) {
      inv.orgs = r[0]; inv.projects = r[1]; inv.userGroups = r[2]; inv.roles = r[3]; inv.licenses = r[4]; inv.auth = r[5];
      inv.roleAssignments = r[6]; inv.resourceGroups = r[7]; inv.serviceAccounts = r[8]; inv.tokens = r[9]; inv.delegates = r[10]; inv.gitopsAgents = r[11];
      return perScope();
    });
  }

  function licenses(j) {
    var d = (j && j.data) || {}, all = d.allModuleLicenses || {}, out = {};
    Object.keys(all).forEach(function (k) {
      var arr = all[k] || []; if (!arr.length) return;
      var best = arr.slice().sort(function (a, b) { return (b.expiryTime || 0) - (a.expiryTime || 0); })[0];
      out[k] = { status: best.status || "ACTIVE", edition: best.edition || "", expiry: best.expiryTime ? new Date(best.expiryTime).toISOString().slice(0, 10) : "" };
    });
    return out;
  }
  function auth(j) {
    var d = (j && j.data) || {}, s = d.ngAuthSettings || [];
    var pw = s.filter(function (x) { return x.settingsType === "USER_PASSWORD"; })[0] || {};
    var ls = pw.loginSettings || {};
    return {
      mechanism: d.authenticationMechanism || "UNKNOWN",
      types: s.map(function (x) { return x.settingsType; }),
      type: d.authenticationMechanism || "",
      twoFactor: d.twoFactorEnabled != null ? !!d.twoFactorEnabled : null,
      lockout: ls.userLockoutPolicy ? !!ls.userLockoutPolicy.enableLockoutPolicy : null,
      pwExpiry: ls.passwordExpirationPolicy ? !!ls.passwordExpirationPolicy.enabled : null,
      pwStrength: ls.passwordStrengthPolicy ? !!ls.passwordStrengthPolicy.enabled : null,
      sessionTimeout: d.sessionTimeoutInMinutes != null ? d.sessionTimeoutInMinutes : null
    };
  }
  // Delegate list shapes differ by Harness version; try the newer one, then the tag list.
  function delegates() {
    function norm(x) {
      var reps = x.delegateReplicas || x.delegateInstanceDetails || [];
      var tags = x.groupCustomSelectors || x.tags || [];
      if (!Array.isArray(tags)) tags = Object.keys(tags);
      return { name: x.groupName || x.delegateGroupName || x.name || x.identifier, connected: !!(x.activelyConnected || x.connectivityStatus === "CONNECTED" || x.status === "CONNECTED"), tags: tags, instances: reps.length || 1, version: x.groupVersion || x.version || "" };
    }
    return call("POST", "/ng/api/delegate-setup/listDelegates", {}, { filterType: "Delegate" }).then(function (j) {
      var d = (j && j.resource) || (j && j.data) || j; return (Array.isArray(d) ? d : rowsOf(j).rows).map(norm);
    }, function () {
      return call("GET", "/ng/api/delegate-group-tags").then(function (j) { var d = (j && j.resource) || rowsOf(j).rows; return (d.delegateGroups || d || []).map(norm); });
    });
  }

  function perScope() {
    var projects = (inv.projects || []).slice();
    if (projects.length > MAX_PROJECTS) { inv.truncated = true; inv.errors.projects = "Read the first " + MAX_PROJECTS + " of " + projects.length + " projects."; projects = projects.slice(0, MAX_PROJECTS); }
    var orgs = inv.orgs || [];
    var scopes = [{}].concat(orgs.map(function (o) { return { orgIdentifier: o.identifier }; }), projects.map(function (p) { return { orgIdentifier: p.orgIdentifier, projectIdentifier: p.identifier }; }));
    var projScopes = scopes.filter(function (s) { return s.projectIdentifier; });
    var errs = {};
    function soft(key) { return function (e) { if (!errs[key] || e.status === 403) errs[key] = String((e && e.message) || e); return null; }; }
    function each(list, fn) { return list.map(function (s) { return function () { return fn(s); }; }); }
    function tag(s) { return function (x) { x.orgIdentifier = x.orgIdentifier || s.orgIdentifier || ""; x.projectIdentifier = x.projectIdentifier || s.projectIdentifier || ""; return x; }; }

    var iacm = inv.licenses && Object.keys(inv.licenses).some(function (k) { return /IACM/i.test(k); });
    var tasks = [].concat(
      each(scopes, function (s) { return paged("POST", "/ng/api/connectors/listV2", s, { filterType: "Connector" }).then(function (r) { return r.map(function (x) { var st = (x.status && x.status.status) || ""; x = pick(x, "connector"); return tag(s)({ identifier: x.identifier, name: x.name, type: x.type, status: st, orgIdentifier: x.orgIdentifier, projectIdentifier: x.projectIdentifier }); }); }, soft("connectors")); }),
      each(scopes, function (s) { return paged("GET", "/ng/api/v2/secrets", s).then(function (r) { return r.map(function (x) { x = pick(x, "secret"); return tag(s)({ identifier: x.identifier, name: x.name, type: x.type, orgIdentifier: x.orgIdentifier, projectIdentifier: x.projectIdentifier }); }); }, soft("secrets")); }),
      each(scopes, function (s) { return paged("POST", "/template/api/templates/list-metadata", Object.assign({ templateListType: "LastUpdated" }, s), { filterType: "Template" }).then(function (r) { return r.map(function (x) { return tag(s)({ identifier: x.identifier, name: x.name, type: x.templateEntityType }); }); }, soft("templates")); }),
      each(scopes, function (s) { return call("GET", "/pm/api/v1/policysets", Object.assign({ per_page: 100 }, s)).then(function (j) { return rowsOf(j).rows.map(function (x) { return tag(s)({ identifier: x.identifier, name: x.name, enabled: !!x.enabled, action: x.action }); }); }, soft("policySets")); }),
      each(scopes, function (s) { return paged("POST", "/ng/api/freeze/list", s, { filterType: "FreezeConfig" }).then(function (r) { return r.map(function (x) { return tag(s)({ identifier: x.identifier, name: x.name, status: x.status }); }); }, soft("freezes")); }),
      each(projScopes, function (s) { return paged("POST", "/pipeline/api/pipelines/list", s, { filterType: "PipelineSetup" }).then(function (r) { return r.map(function (x) { var e = x.executionSummaryInfo || {}; return tag(s)({ identifier: x.identifier, name: x.name, modules: x.modules || [], storeType: x.storeType || (x.gitDetails && x.gitDetails.repoName ? "REMOTE" : "INLINE"), lastStatus: e.lastExecutionStatus || "", lastRun: e.lastExecutionTs ? new Date(e.lastExecutionTs).toISOString().slice(0, 10) : "" }); }); }, soft("pipelines")); }),
      each(projScopes, function (s) { return paged("GET", "/ng/api/servicesV2", s).then(function (r) { return r.map(function (x) { x = pick(x, "service"); return tag(s)({ identifier: x.identifier, name: x.name, deploymentType: (String(x.yaml || "").match(/type:\s*(\w+)/) || [])[1] || "" }); }); }, soft("services")); }),
      each(projScopes, function (s) { return paged("GET", "/ng/api/environmentsV2", s).then(function (r) { return r.map(function (x) { x = pick(x, "environment"); return tag(s)({ identifier: x.identifier, name: x.name, type: x.type }); }); }, soft("environments")); }),
      iacm ? each(projScopes, function (s) { return call("GET", "/iacm/api/orgs/" + encodeURIComponent(s.orgIdentifier) + "/projects/" + encodeURIComponent(s.projectIdentifier) + "/workspaces", { limit: 100 }).then(function (j) { return rowsOf(j).rows.map(function (x) { return tag(s)({ identifier: x.identifier, name: x.name, provisioner: x.provisioner }); }); }, soft("workspaces")); }) : []
    );
    var counts = [scopes.length, scopes.length, scopes.length, scopes.length, scopes.length, projScopes.length, projScopes.length, projScopes.length, iacm ? projScopes.length : 0];
    var keys = ["connectors", "secrets", "templates", "policySets", "freezes", "pipelines", "services", "environments", "workspaces"];
    step("Reading " + scopes.length + " scopes");
    return pool(tasks, 8).then(function (res) {
      var o = 0;
      keys.forEach(function (k, i) {
        var part = res.slice(o, o + counts[i]); o += counts[i];
        var ok = part.filter(function (x) { return x; });
        // null = could not read at all (shown as "Can't tell"); [] = read and empty.
        inv[k] = !counts[i] ? (k === "workspaces" ? [] : null) : ok.length ? [].concat.apply([], ok) : null;
        if (inv[k]) inv[k].forEach(function (x) { x.scope = scopeOf(x); });
        if (errs[k] && !ok.length) inv.errors[k] = errs[k];
      });
    });
  }

  main().then(function () {
    RUN.inventory = inv; RUN.step = "Done"; RUN.state = "done"; RUN.finishedAt = Date.now();
  }, function (e) {
    RUN.error = String((e && e.message) || e); RUN.state = "error"; RUN.inventory = inv;
  });
})();
