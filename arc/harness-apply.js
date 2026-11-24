// Arc Bridge — guarded apply executor.
//
// Arc turns each plan item into a "recipe" (method, path, query, body). This module is the
// only code that writes to Harness, and it refuses anything that is not a CREATE on the
// allowlist below. The account is always the one in the open tab's URL — a recipe can never
// redirect a write to a different account. Nothing here deletes or updates existing entities.
(() => {
  const NS = (globalThis.ArcBridge = globalThis.ArcBridge || {});
  if (NS.apply) return;

  // path -> human label. Exact path match, POST only.
  const ALLOWED = {
    "/ng/api/organizations": "Create organization",
    "/ng/api/projects": "Create project",
    "/ng/api/user-groups": "Create user group",
    "/resourcegroup/api/v2/resourcegroup": "Create resource group",
    "/authz/api/roles": "Create role",
    "/authz/api/roleassignments": "Create role assignment",
    "/ng/api/environmentsV2": "Create environment",
    "/ng/api/servicesV2": "Create service",
    "/ng/api/freeze": "Create freeze window",
    "/pm/api/v1/policies": "Create OPA policy",
    "/pm/api/v1/policysets": "Create OPA policy set",
    "/ng/api/serviceaccount": "Create service account",
  };
  const ALLOWED_QUERY = new Set(["orgIdentifier", "projectIdentifier"]);
  const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

  function validate(recipe) {
    const problems = [];
    if (!recipe || typeof recipe !== "object") return ["Recipe missing"];
    if (recipe.method !== "POST") problems.push("Only POST (create) requests are allowed");
    if (!Object.prototype.hasOwnProperty.call(ALLOWED, recipe.path)) problems.push("Endpoint not on the allowlist: " + recipe.path);
    const q = recipe.query || {};
    Object.keys(q).forEach((k) => {
      if (!ALLOWED_QUERY.has(k)) problems.push("Query parameter not allowed: " + k);
      else if (q[k] && !IDENT.test(String(q[k]))) problems.push("Invalid identifier for " + k + ": " + q[k]);
    });
    const ct = recipe.contentType || "application/json";
    if (ct !== "application/json" && ct !== "application/yaml") problems.push("Unsupported content type " + ct);
    if (ct === "application/json" && (typeof recipe.body !== "object" || recipe.body === null)) problems.push("JSON body missing");
    if (ct === "application/yaml" && typeof recipe.body !== "string") problems.push("YAML body missing");
    return problems;
  }

  function describe(recipe) {
    return {
      label: ALLOWED[recipe.path] || recipe.path,
      method: recipe.method,
      path: recipe.path,
      query: recipe.query || {},
      contentType: recipe.contentType || "application/json",
      body: recipe.body,
    };
  }

  // A 400/409 that says the thing already exists is a success for reconciliation purposes.
  function alreadyExists(err) {
    const msg = String((err && err.message) || "").toLowerCase();
    return (err && err.status === 409) || /already exists|duplicate|already present|is not unique/.test(msg);
  }

  async function execute(recipe) {
    const problems = validate(recipe);
    if (problems.length) {
      const e = new Error(problems.join("; "));
      e.status = 0;
      e.blocked = true;
      throw e;
    }
    const started = Date.now();
    try {
      const data = await NS.session.call("POST", recipe.path, {
        query: recipe.query || {},
        body: recipe.body,
        contentType: recipe.contentType || "application/json",
        timeoutMs: 30000,
      });
      return { ok: true, outcome: "created", status: 200, ms: Date.now() - started, response: summarize(data) };
    } catch (err) {
      if (alreadyExists(err)) {
        return { ok: true, outcome: "already-exists", status: err.status || 400, ms: Date.now() - started, response: err.message };
      }
      return { ok: false, outcome: "failed", status: err.status || 0, ms: Date.now() - started, error: String(err.message || err) };
    }
  }

  function summarize(data) {
    if (!data || typeof data !== "object") return data;
    const d = data.data || data;
    if (d && typeof d === "object") {
      const inner = d.organization || d.project || d.userGroup || d.resourceGroup || d.role || d.roleAssignment || d.environment || d.service || d;
      return { status: data.status || "SUCCESS", identifier: inner.identifier || null, name: inner.name || null };
    }
    return { status: data.status || "SUCCESS" };
  }

  // Order items so parents are created before children (org -> project -> RG -> role -> RA).
  function order(items) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const seen = new Set();
    const out = [];
    function visit(item, depth) {
      if (seen.has(item.id) || depth > 20) return;
      (item.dependsOn || []).forEach((d) => {
        const dep = byId.get(d);
        if (dep) visit(dep, depth + 1);
      });
      seen.add(item.id);
      out.push(item);
    }
    items.forEach((i) => visit(i, 0));
    return out;
  }

  NS.apply = { validate, describe, execute, order, allowlist: Object.assign({}, ALLOWED) };
})();
