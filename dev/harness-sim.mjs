#!/usr/bin/env node
// Harness simulator for the Arc Sync demo: a zero-dependency Node HTTP server (port 4600).
//
//   node dev/harness-sim.mjs            # http://localhost:4600/ng/account/NWPAYDEMO01/home
//   PORT=4601 node dev/harness-sim.mjs
//
// It serves
// - a fake Harness UI page at /ng/account/NWPAYDEMO01/... that loads dev/chrome-shim.js, the REAL
//   background.js and the REAL arc/*.js content scripts, so the Arc Sync panel runs exactly as in
//   the browser extension (talking to Arc at http://localhost:3000 through the background proxy);
// - the Harness /gateway REST endpoints arc/harness-session.js and arc/harness-inventory.js call,
//   answering with the simulated account in dev/sim-account.mjs (drift on purpose);
// - the POST create endpoints on arc/harness-apply.js's allowlist, which add to the in-memory
//   account so a rescan shows the item as done. POST /__sim/reset restores the initial state.
//
// Nothing here talks to a real Harness account.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACCOUNT_ID, initialAccount } from "./sim-account.mjs";
import { renderHarnessPage } from "./sim-page.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STATIC = new Map([
  ["/dev/chrome-shim.js", "dev/chrome-shim.js"],
  ["/background.js", "background.js"],
  ["/manifest.json", "manifest.json"],
  ["/pill.js", "pill.js"],
  ["/pill.css", "pill.css"],
  ["/arc/harness-session.js", "arc/harness-session.js"],
  ["/arc/harness-inventory.js", "arc/harness-inventory.js"],
  ["/arc/harness-apply.js", "arc/harness-apply.js"],
  ["/arc/arc-ui.js", "arc/arc-ui.js"],
  ["/arc/advisor-rubric.js", "arc/advisor-rubric.js"],
  ["/arc/advisor-audit.js", "arc/advisor-audit.js"],
  ["/arc/arc-ui-sync.js", "arc/arc-ui-sync.js"],
  ["/arc/arc-tracker.js", "arc/arc-tracker.js"],
  ["/arc/arc-calls.js", "arc/arc-calls.js"],
  ["/arc/arc-calls-collect.js", "arc/arc-calls-collect.js"],
  ["/arc/arc-notify.js", "arc/arc-notify.js"],
  ["/arc/arc-content.js", "arc/arc-content.js"],
  ["/icons/icon48.png", "icons/icon48.png"],
]);

// ------------------------------------------------------------------ scope + paging helpers

function scopeFromQuery(q) {
  const s = {};
  if (q.get("orgIdentifier")) s.org = q.get("orgIdentifier");
  if (s.org && q.get("projectIdentifier")) s.project = q.get("projectIdentifier");
  return s;
}

const sameScope = (a, b) => (a.org || "") === (b.org || "") && (a.project || "") === (b.project || "");

function rowsAt(list, scope) {
  return list.filter((e) => sameScope(e.scope, scope)).map((e) => e.row);
}

/** NG paging (pageIndex/pageSize) or v2 paging (page/size). */
function page(rows, q) {
  const size = Number(q.get("pageSize") || q.get("size") || q.get("per_page") || 100);
  const index = Number(q.get("pageIndex") || q.get("page") || 0);
  const content = rows.slice(index * size, index * size + size);
  return { content, totalPages: Math.max(1, Math.ceil(rows.length / size)), totalItems: rows.length, pageIndex: index };
}

const ok = (data) => ({ status: "SUCCESS", data, metaData: null, correlationId: "sim" });

// ------------------------------------------------------------------ read routes

const LISTS = {
  "GET /ng/api/organizations": "orgs",
  "GET /ng/api/user-groups": "userGroups",
  "GET /authz/api/roleassignments": "roleAssignments",
  "GET /resourcegroup/api/v2/resourcegroup": "resourceGroups",
  "GET /authz/api/roles": "roles",
  "POST /ng/api/connectors/listV2": "connectors",
  "POST /ng/api/v2/secrets/list": "secrets",
  "GET /ng/api/environmentsV2": "environments",
  "GET /ng/api/servicesV2": "services",
  "POST /pipeline/api/pipelines/list": "pipelines",
  "POST /template/api/templates/list-metadata": "templates",
  "POST /ng/api/freeze/list": "freezeWindows",
};
/** OPA answers bare arrays. */
const OPA_LISTS = { "GET /pm/api/v1/policies": "policies", "GET /pm/api/v1/policysets": "policySets" };

function readRoute(state, key, path, q) {
  if (state.forbidden[path]) return [403, { code: "ACCESS_DENIED", message: state.forbidden[path] }];
  if (LISTS[key]) return [200, ok(page(rowsAt(state[LISTS[key]], scopeFromQuery(q)), q))];
  if (OPA_LISTS[key]) return [200, rowsAt(state[OPA_LISTS[key]], scopeFromQuery(q))];
  if (key === "GET /ng/api/projects") {
    const org = q.get("orgIdentifier");
    return [200, ok(page(state.projects.filter((p) => p.scope.org === org).map((p) => p.row), q))];
  }
  if (key === "POST /ng/api/delegate-groups/listV2") {
    return [200, { metaData: {}, resource: { delegateGroupDetails: rowsAt(state.delegates, scopeFromQuery(q)) } }];
  }
  if (key === "GET /ng/api/licenses/account") return [200, ok({ accountId: ACCOUNT_ID, allModuleLicenses: state.licenses })];
  if (key === "GET /ng/api/authentication-settings") return [200, ok(state.auth)];
  if (key === "POST /ng/api/user/aggregate") return [200, ok({ totalItems: state.userCount, content: [] })];
  if (key === "GET /ng/api/accounts/" + ACCOUNT_ID) return [200, ok({ identifier: ACCOUNT_ID, ...state.account })];
  return null;
}

// ------------------------------------------------------------------ create routes (apply allowlist)

function yamlField(text, field) {
  const m = String(text).match(new RegExp("^\\s*" + field + ":\\s*['\"]?([^'\"\\n]+)", "m"));
  return m ? m[1].trim() : undefined;
}

function identity(body, wrapper) {
  if (typeof body === "string") return { identifier: yamlField(body, "identifier"), name: yamlField(body, "name") };
  const inner = (wrapper && body && body[wrapper]) || body || {};
  return { identifier: inner.identifier, name: inner.name || inner.identifier, inner };
}

const CREATES = {
  "/ng/api/organizations": { list: "orgs", wrap: "organization", scope: () => ({}), row: (i) => ({ organization: { ...i.inner, description: i.inner.description || "" } }) },
  "/ng/api/projects": { list: "projects", wrap: "project", scope: (s, i) => ({ org: s.org || i.inner.orgIdentifier }), row: (i, s) => ({ project: { modules: [], ...i.inner, orgIdentifier: s.org } }) },
  "/ng/api/user-groups": { list: "userGroups", row: (i) => ({ users: [], ...i.inner }) },
  "/ng/api/environmentsV2": { list: "environments", row: (i, s) => ({ environment: { ...i.inner, orgIdentifier: s.org, projectIdentifier: s.project } }) },
  "/ng/api/servicesV2": { list: "services", row: (i, s) => ({ service: { ...i.inner, orgIdentifier: s.org, projectIdentifier: s.project } }) },
  "/ng/api/freeze": { list: "freezeWindows", row: (i) => ({ identifier: i.identifier, name: i.name, status: "Enabled" }) },
  "/pm/api/v1/policysets": { list: "policySets", row: (i) => ({ enabled: true, ...i.inner }) },
  "/pm/api/v1/policies": { list: "policies", row: (i) => ({ identifier: i.identifier, name: i.name }) },
  "/resourcegroup/api/v2/resourcegroup": { list: "resourceGroups", wrap: "resourceGroup", row: (i) => ({ resourceGroup: i.inner, harnessManaged: false }) },
  "/authz/api/roles": { list: "roles", row: (i) => ({ role: i.inner, harnessManaged: false }) },
  "/authz/api/roleassignments": { list: "roleAssignments", row: (i) => ({ roleAssignment: i.inner }) },
  "/ng/api/serviceaccount": { list: "serviceAccounts", row: (i) => i.inner },
};

function rowIdentifier(listName, row) {
  const inner = row.organization || row.project || row.environment || row.service || row.resourceGroup || row.role || row.roleAssignment || row;
  return inner.identifier;
}

function createRoute(state, path, q, body) {
  const spec = CREATES[path];
  if (!spec) return null;
  const id = identity(body, spec.wrap);
  if (!id.identifier) return [400, { code: "INVALID_REQUEST", message: "identifier is required" }];
  const fromQuery = scopeFromQuery(q);
  const scope = spec.scope ? spec.scope(fromQuery, id) : fromQuery;
  if (scope.org && !state.orgs.some((o) => o.row.organization.identifier === scope.org)) {
    return [404, { code: "RESOURCE_NOT_FOUND", message: "Organization " + scope.org + " does not exist" }];
  }
  const list = state[spec.list];
  if (list.some((e) => sameScope(e.scope, scope) && rowIdentifier(spec.list, e.row) === id.identifier)) {
    return [409, { code: "DUPLICATE_FIELD", message: id.identifier + " already exists" }];
  }
  const row = spec.row(id, scope);
  list.push({ scope, row });
  state.log.push({ at: new Date().toISOString(), path, scope, identifier: id.identifier });
  return [200, ok(row)];
}

// ------------------------------------------------------------------ server

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return null;
  if (String(req.headers["content-type"] || "").includes("yaml")) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function send(res, status, body, type) {
  const isText = typeof body === "string" || Buffer.isBuffer(body);
  res.writeHead(status, { "content-type": type || "application/json", "cache-control": "no-store" });
  res.end(isText ? body : JSON.stringify(body));
}

async function gateway(state, req, res, url) {
  const path = url.pathname.slice("/gateway".length);
  const q = url.searchParams;
  const acct = q.get("accountIdentifier") || q.get("accountId") || q.get("routingId");
  if (acct !== ACCOUNT_ID) return send(res, 404, { code: "ACCOUNT_NOT_FOUND", message: "Unknown account " + acct });
  if (!String(req.headers.authorization || "").startsWith("Bearer ")) {
    return send(res, 401, { code: "INVALID_TOKEN", message: "Session expired" });
  }
  const body = req.method === "POST" ? await readBody(req) : null;
  const key = req.method + " " + path;
  const read = readRoute(state, key, path, q);
  if (read && !(req.method === "POST" && CREATES[path])) return send(res, read[0], read[1]);
  const created = req.method === "POST" ? createRoute(state, path, q, body) : null;
  if (created) return send(res, created[0], created[1]);
  if (path === "/audit/api/streaming-destinations" && state.forbidden[path]) {
    return send(res, 403, { code: "ACCESS_DENIED", message: state.forbidden[path] });
  }
  return send(res, 404, { code: "RESOURCE_NOT_FOUND", message: "Simulator has no route " + key });
}

// Kantata and Slack stand-ins for the delivery-tracker Send (arc/arc-notify.js): the sim page
// points the extension here, so a demo never reaches the real services. Every call is recorded.
async function notifyMock(state, req, res, url) {
  const body = await readBody(req);
  const service = url.pathname.startsWith("/__sim/slack/") ? "slack" : "kantata";
  const path = url.pathname.slice(service === "slack" ? "/__sim/slack".length : "/__sim/kantata/api/v1".length);
  if (service === "kantata" && !String(req.headers.authorization || "").startsWith("Bearer ")) return send(res, 401, { errors: [{ message: "No token" }] });
  state.notify.push({ at: new Date().toISOString(), service, method: req.method, path, body });
  if (service === "slack") return send(res, 200, "ok", "text/plain");
  const story = path.match(/^\/stories\/(\d+)\.json$/);
  if (req.method === "PUT" && story) return send(res, 200, { count: 1, results: [{ key: "stories", id: story[1] }], stories: { [story[1]]: { id: story[1], ...(body && body.story) } } });
  if (req.method === "POST" && path === "/posts.json") return send(res, 200, { count: 1, results: [{ key: "posts", id: String(9000 + state.notify.length) }] });
  return send(res, 404, { errors: [{ message: "Simulator has no Kantata route " + req.method + " " + path }] });
}

async function serveStatic(res, rel) {
  const type = rel.endsWith(".png") ? "image/png" : rel.endsWith(".json") ? "application/json" : rel.endsWith(".css") ? "text/css" : "text/javascript";
  send(res, 200, await readFile(join(ROOT, rel)), type);
}

export function startSim(port = Number(process.env.PORT || 4600), opts = {}) {
  let state = initialAccount();
  state.log = [];
  state.notify = [];
  const arcUrl = opts.arcUrl || process.env.ARC_URL || "http://localhost:3000";
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://localhost:" + port);
      if (url.pathname.startsWith("/gateway/")) return await gateway(state, req, res, url);
      if (STATIC.has(url.pathname)) return await serveStatic(res, STATIC.get(url.pathname));
      if (url.pathname === "/__sim/reset" && req.method === "POST") {
        state = initialAccount();
        state.log = [];
        state.notify = [];
        return send(res, 200, { ok: true });
      }
      if (url.pathname === "/__sim/state") return send(res, 200, { creates: state.log, notify: state.notify });
      if (url.pathname.startsWith("/__sim/kantata/api/v1/") || url.pathname.startsWith("/__sim/slack/")) return await notifyMock(state, req, res, url);
      if (url.pathname === "/" || url.pathname === "/ng" || url.pathname === "/ng/") {
        res.writeHead(302, { location: "/ng/account/" + ACCOUNT_ID + "/home/get-started" });
        return res.end();
      }
      if (url.pathname.startsWith("/ng/account/")) return send(res, 200, renderHarnessPage({ accountId: ACCOUNT_ID, arcUrl }), "text/html; charset=utf-8");
      return send(res, 404, "Not found", "text/plain");
    } catch (e) {
      return send(res, 500, { code: "SIM_ERROR", message: String((e && e.message) || e) });
    }
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = await startSim();
  const { port } = server.address();
  console.log("[harness-sim] Harness simulator on http://localhost:" + port + "/ng/account/" + ACCOUNT_ID + "/home/get-started");
  console.log("[harness-sim] Arc must allow this origin: HARC_BRIDGE_ORIGINS=http://localhost:" + port);
}
