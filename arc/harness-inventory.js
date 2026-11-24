// Arc Bridge — read-only account inventory.
//
// Collects the parts of a Harness account an implementation plan talks about (orgs,
// projects, access control, delegates, connectors, secrets metadata, CD entities, governance)
// into one "observed snapshot" (schema arc-bridge/snapshot@1). Secret VALUES are never read;
// users are counted, never listed. Every area is best-effort: a 403 on one area is recorded
// in `errors` and the rest of the snapshot still ships.
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.inventory) return;

  const MAX_ORGS = 40;
  const MAX_PROJECTS = 60;
  const CONCURRENCY = 6;

  const pick = (obj, keys) => {
    for (const k of keys) {
      if (obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== "") return obj[k];
    }
    return undefined;
  };

  function scopeQuery(scope) {
    const q = {};
    if (scope && scope.org) q.orgIdentifier = scope.org;
    if (scope && scope.project) q.projectIdentifier = scope.project;
    return q;
  }

  function scopeOf(entity, fallback) {
    const org = pick(entity, ["orgIdentifier"]) || (fallback && fallback.org) || undefined;
    const project = pick(entity, ["projectIdentifier"]) || (fallback && fallback.project) || undefined;
    const s = {};
    if (org) s.org = org;
    if (org && project) s.project = project;
    return s;
  }

  function moduleList(licenseData) {
    const d = (licenseData && licenseData.data) || {};
    const all = d.allModuleLicenses || d.moduleLicenses || {};
    const out = [];
    Object.keys(all).forEach((mod) => {
      const lic = all[mod];
      const list = Array.isArray(lic) ? lic : [lic];
      if (list.some((l) => l && (l.status === "ACTIVE" || l.status === undefined))) out.push(mod);
    });
    return out.sort();
  }

  // --- per-area collectors ------------------------------------------------------------

  async function collectAccount(S, snap) {
    const [lic, auth, users] = await Promise.all([
      S.call("GET", "/ng/api/licenses/account").catch((e) => recordError(snap, "licenses", e)),
      S.call("GET", "/ng/api/authentication-settings").catch((e) => recordError(snap, "authentication", e)),
      S.call("POST", "/ng/api/user/aggregate", { query: { pageIndex: 0, pageSize: 1 }, body: {} }).catch((e) =>
        recordError(snap, "users", e),
      ),
    ]);
    snap.account.modules = lic ? moduleList(lic) : [];
    const ad = auth && auth.data;
    if (ad) {
      snap.account.authMechanism = ad.authenticationMechanism || null;
      snap.account.ssoProviders = (ad.ngAuthSettings || [])
        .map((s) => s && (s.settingsType || s.type))
        .filter((t) => t && t !== "USER_PASSWORD" && t !== "USERNAME_PASSWORD");
      snap.account.twoFactorEnforced = Boolean(ad.twoFactorEnabled);
    }
    const ud = users && users.data;
    if (ud && typeof ud.totalItems === "number") snap.account.userCount = ud.totalItems;
  }

  async function collectOrgs(S, snap) {
    const r = await S.listAll("GET", "/ng/api/organizations", { maxPages: 5 });
    snap.orgs = r.items
      .map((x) => x.organization || x)
      .map((o) => ({ identifier: o.identifier, name: o.name, description: o.description || "" }));
    if (snap.orgs.length > MAX_ORGS) {
      snap.truncated.orgs = true;
    }
  }

  async function collectProjects(S, snap) {
    const orgs = snap.orgs.slice(0, MAX_ORGS);
    const res = await S.mapLimit(orgs, CONCURRENCY, (o) =>
      S.listAll("GET", "/ng/api/projects", { query: { orgIdentifier: o.identifier, hasModule: false }, maxPages: 5 }),
    );
    res.forEach((r, i) => {
      if (r.error) return recordError(snap, "projects:" + orgs[i].identifier, r.error);
      r.value.items
        .map((x) => x.project || x)
        .forEach((p) =>
          snap.projects.push({
            orgIdentifier: p.orgIdentifier || orgs[i].identifier,
            identifier: p.identifier,
            name: p.name,
            modules: p.modules || [],
          }),
        );
      return undefined;
    });
  }

  function scopes(snap) {
    const list = [{}];
    snap.orgs.slice(0, MAX_ORGS).forEach((o) => list.push({ org: o.identifier }));
    const projects = snap.projects.slice(0, MAX_PROJECTS);
    if (snap.projects.length > MAX_PROJECTS) snap.truncated.projects = true;
    projects.forEach((p) => list.push({ org: p.orgIdentifier, project: p.identifier }));
    return list;
  }

  // Runs `fetcher(scope)` across every scope and flattens the mapped rows into snap[key].
  async function perScope(S, snap, key, scopeList, fetcher, mapRow) {
    const res = await S.mapLimit(scopeList, CONCURRENCY, fetcher);
    res.forEach((r, i) => {
      if (r.error) {
        if (r.error.status !== 404) recordError(snap, key + scopeLabel(scopeList[i]), r.error);
        return;
      }
      r.value.items.forEach((row) => {
        const mapped = mapRow(row, scopeList[i]);
        if (mapped) snap[key].push(mapped);
      });
    });
  }

  function scopeLabel(s) {
    if (!s || !s.org) return "@account";
    return s.project ? "@" + s.org + "/" + s.project : "@" + s.org;
  }

  const sameScope = (a, b) => (a.org || "") === (b.org || "") && (a.project || "") === (b.project || "");

  async function collectAccess(S, snap, scopeList) {
    await perScope(
      S,
      snap,
      "userGroups",
      scopeList,
      (s) => S.listAll("GET", "/ng/api/user-groups", { query: scopeQuery(s), maxPages: 5 }),
      (g, s) => ({
        scope: s,
        identifier: g.identifier,
        name: g.name,
        userCount: Array.isArray(g.users) ? g.users.length : 0,
        ssoLinked: Boolean(g.ssoLinked),
        harnessManaged: Boolean(g.harnessManaged),
      }),
    );
    await perScope(
      S,
      snap,
      "roleAssignments",
      scopeList,
      (s) => S.listAll("GET", "/authz/api/roleassignments", { query: scopeQuery(s), maxPages: 5 }),
      (row, s) => {
        const ra = row.roleAssignment || row;
        const p = ra.principal || {};
        return {
          scope: s,
          identifier: ra.identifier,
          roleIdentifier: ra.roleIdentifier,
          resourceGroupIdentifier: ra.resourceGroupIdentifier,
          principalType: p.type,
          principalIdentifier: p.identifier,
          principalScopeLevel: p.scopeLevel || null,
          managed: Boolean(ra.managed || row.harnessManaged),
          disabled: Boolean(ra.disabled),
        };
      },
    );
    const accountAndOrgs = scopeList.filter((s) => !s.project);
    await perScope(
      S,
      snap,
      "resourceGroups",
      accountAndOrgs,
      (s) =>
        S.listAll("GET", "/resourcegroup/api/v2/resourcegroup", { query: scopeQuery(s), maxPages: 3 }).catch(() =>
          S.listAll("GET", "/authz/api/v2/resourcegroup", { query: scopeQuery(s), maxPages: 3 }),
        ),
      (row, s) => {
        const rg = row.resourceGroup || row;
        if (!sameScope(scopeOf(rg, s), s)) return null;
        return {
          scope: s,
          identifier: rg.identifier,
          name: rg.name,
          harnessManaged: Boolean(row.harnessManaged),
          includeAllResources: Boolean(rg.resourceFilter && rg.resourceFilter.includeAllResources),
        };
      },
    );
    await perScope(
      S,
      snap,
      "roles",
      accountAndOrgs,
      (s) => S.listAll("GET", "/authz/api/roles", { query: scopeQuery(s), maxPages: 3 }),
      (row, s) => {
        const r = row.role || row;
        return { scope: s, identifier: r.identifier, name: r.name, harnessManaged: Boolean(row.harnessManaged) };
      },
    );
  }

  // How a connector authenticates, without any credential value: the auth mechanism (e.g.
  // UsernameToken, GithubApp, OAuth, Ssh), the API access type, the cloud credential type
  // (InheritFromDelegate, ManualConfig, Irsa, OidcAuthentication) and whether it runs on a delegate.
  function connectorAuth(spec) {
    const sp = spec || {};
    const a = sp.authentication || sp.auth || null;
    return {
      authType: (a && a.spec && a.spec.type) || (a && a.type) || null,
      apiAccessType: (sp.apiAccess && sp.apiAccess.type) || null,
      credentialType: (sp.credential && sp.credential.type) || null,
      executeOnDelegate: typeof sp.executeOnDelegate === "boolean" ? sp.executeOnDelegate : null,
    };
  }

  async function collectPlatform(S, snap, scopeList) {
    await perScope(
      S,
      snap,
      "connectors",
      scopeList,
      (s) => S.listAll("POST", "/ng/api/connectors/listV2", { query: scopeQuery(s), body: { filterType: "Connector" }, maxPages: 5 }),
      (row, s) => {
        const c = row.connector || row;
        return {
          scope: s,
          identifier: c.identifier,
          name: c.name,
          type: c.type,
          status: row.status && row.status.status ? row.status.status : null,
          delegateSelectors: (c.spec && c.spec.delegateSelectors) || [],
          ...connectorAuth(c.spec),
        };
      },
    );
    await perScope(
      S,
      snap,
      "secrets",
      scopeList,
      (s) =>
        S.listAll("POST", "/ng/api/v2/secrets/list", { query: scopeQuery(s), body: { filterType: "Secret" }, maxPages: 3 }),
      (row, s) => {
        const sec = row.secret || row;
        return {
          scope: s,
          identifier: sec.identifier,
          name: sec.name,
          type: sec.type,
          secretManager: sec.spec && sec.spec.secretManagerIdentifier ? sec.spec.secretManagerIdentifier : null,
        };
      },
    );
    const accountAndOrgs = scopeList.filter((s) => !s.project);
    await perScope(
      S,
      snap,
      "delegates",
      accountAndOrgs,
      (s) =>
        S.call("POST", "/ng/api/delegate-groups/listV2", { query: scopeQuery(s), body: { filterType: "Delegate" } }).then(
          // Harness answers this one as { resource: { delegateGroupDetails: [...] } }.
          (res) => ({ items: (res && res.resource && res.resource.delegateGroupDetails) || S.contentOf(res) }),
        ),
      (row, s) => ({
        scope: s,
        name: row.groupName || row.name || row.delegateGroupIdentifier,
        type: row.delegateType || null,
        connected: Boolean(row.activelyConnected || row.connectivityStatus === "connected"),
        instances: Array.isArray(row.delegateInstanceDetails) ? row.delegateInstanceDetails.length : 0,
        version: row.groupVersion || null,
        tags: row.groupImplicitSelectors ? Object.keys(row.groupImplicitSelectors) : [],
      }),
    );
  }

  async function collectDelivery(S, snap, scopeList) {
    const projectScopes = scopeList.filter((s) => s.project);
    const nonProject = scopeList.filter((s) => !s.project);
    await perScope(
      S,
      snap,
      "environments",
      scopeList,
      (s) => S.listAll("GET", "/ng/api/environmentsV2", { query: scopeQuery(s), paging: "page", maxPages: 3 }),
      (row, s) => {
        const e = row.environment || row;
        if (!sameScope(scopeOf(e, {}), s)) return null;
        return { scope: s, identifier: e.identifier, name: e.name, type: e.type };
      },
    );
    await perScope(
      S,
      snap,
      "services",
      scopeList,
      (s) => S.listAll("GET", "/ng/api/servicesV2", { query: scopeQuery(s), paging: "page", maxPages: 3 }),
      (row, s) => {
        const sv = row.service || row;
        if (!sameScope(scopeOf(sv, {}), s)) return null;
        return { scope: s, identifier: sv.identifier, name: sv.name };
      },
    );
    await perScope(
      S,
      snap,
      "pipelines",
      projectScopes,
      (s) =>
        S.listAll("POST", "/pipeline/api/pipelines/list", {
          query: scopeQuery(s),
          body: { filterType: "PipelineSetup" },
          paging: "page",
          maxPages: 3,
        }),
      (p, s) => ({
        scope: s,
        identifier: p.identifier,
        name: p.name,
        storeType: p.storeType || "INLINE",
        modules: p.modules || [],
        lastStatus: p.executionSummaryInfo && p.executionSummaryInfo.lastExecutionStatus ? p.executionSummaryInfo.lastExecutionStatus : null,
      }),
    );
    await perScope(
      S,
      snap,
      "templates",
      nonProject.concat(projectScopes),
      (s) =>
        S.listAll("POST", "/template/api/templates/list-metadata", {
          query: Object.assign({ templateListType: "Stable" }, scopeQuery(s)),
          body: { filterType: "Template" },
          paging: "page",
          maxPages: 3,
        }),
      (t, s) => {
        if (!sameScope(scopeOf(t, {}), s)) return null;
        return { scope: s, identifier: t.identifier, name: t.name, versionLabel: t.versionLabel, entityType: t.templateEntityType, storeType: t.storeType || null };
      },
    );
  }

  async function collectGovernance(S, snap, scopeList) {
    await perScope(
      S,
      snap,
      "freezeWindows",
      scopeList,
      (s) =>
        S.listAll("POST", "/ng/api/freeze/list", { query: scopeQuery(s), body: { filterType: "FreezeWindow" }, maxPages: 2 }),
      (f, s) => ({ scope: s, identifier: f.identifier, name: f.name, status: f.status || null }),
    );
    const accountAndOrgs = scopeList.filter((s) => !s.project);
    await perScope(
      S,
      snap,
      "policies",
      accountAndOrgs,
      (s) => S.listAll("GET", "/pm/api/v1/policies", { query: scopeQuery(s), paging: "per_page", maxPages: 3 }),
      (p, s) => ({ scope: s, identifier: p.identifier, name: p.name }),
    );
    await perScope(
      S,
      snap,
      "policySets",
      accountAndOrgs,
      (s) => S.listAll("GET", "/pm/api/v1/policysets", { query: scopeQuery(s), paging: "per_page", maxPages: 3 }),
      (p, s) => ({
        scope: s,
        identifier: p.identifier,
        name: p.name,
        type: p.type || null,
        action: p.action || null,
        enabled: p.enabled !== false,
        // Only when the row carries its policies; null tells Arc the count is unknown (4.6).
        policyCount: Array.isArray(p.policies) ? p.policies.length : null,
      }),
    );
  }

  // Audit streaming has no snapshot field of its own: the read only proves the session can see
  // it, so a 403 lands in `errors` and Arc reports that area as manual (Requirement 4.8).
  async function collectAuditStreaming(S, snap) {
    await S.call("GET", "/audit/api/streaming-destinations", { query: { pageIndex: 0, pageSize: 10 } }).catch((e) =>
      recordError(snap, "auditStreaming", e),
    );
  }

  function recordError(snap, area, e) {
    snap.errors.push({ area, status: (e && e.status) || 0, message: String((e && e.message) || e).slice(0, 240) });
    return null;
  }

  function emptySnapshot(info, extVersion) {
    return {
      schema: "arc-bridge/snapshot@1",
      capturedAt: new Date().toISOString(),
      source: { extensionVersion: extVersion || "", origin: info.origin, surface: "chrome-extension" },
      account: { id: info.accountId, name: null, modules: [], authMechanism: null, ssoProviders: [] },
      orgs: [],
      projects: [],
      userGroups: [],
      roles: [],
      roleAssignments: [],
      resourceGroups: [],
      connectors: [],
      secrets: [],
      delegates: [],
      environments: [],
      services: [],
      pipelines: [],
      templates: [],
      freezeWindows: [],
      policies: [],
      policySets: [],
      errors: [],
      truncated: {},
    };
  }

  // onProgress(label) lets the overlay show which area is being read.
  async function collect(extVersion, onProgress) {
    const S = NS.session;
    const info = S.sessionInfo();
    if (!info.accountId) throw new Error("Open a page inside a Harness account (URL contains /account/<id>/).");
    const snap = emptySnapshot(info, extVersion);
    const step = (label) => onProgress && onProgress(label);
    step("Account, licences and sign-in settings");
    await collectAccount(S, snap);
    const acct = await S.call("GET", "/ng/api/accounts/" + encodeURIComponent(info.accountId)).catch(() => null);
    if (acct && acct.data) snap.account.name = acct.data.name || acct.data.companyName || null;
    step("Organizations");
    await collectOrgs(S, snap);
    step("Projects");
    await collectProjects(S, snap);
    const scopeList = scopes(snap);
    step("Access control (user groups, roles, resource groups)");
    await collectAccess(S, snap, scopeList);
    step("Delegates, connectors and secrets");
    await collectPlatform(S, snap, scopeList);
    step("Environments, services, pipelines and templates");
    await collectDelivery(S, snap, scopeList);
    step("Governance (OPA policies, freeze windows)");
    await collectGovernance(S, snap, scopeList);
    await collectAuditStreaming(S, snap);
    snap.capturedAt = new Date().toISOString();
    return snap;
  }

  NS.inventory = { collect };
})();
