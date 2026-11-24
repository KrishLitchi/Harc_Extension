#!/usr/bin/env python3
"""Local stand-in for a Harness account, for testing the panel end to end without a real login.

  python3 dev/mock-harness.py          # serves http://127.0.0.1:8766
  open http://127.0.0.1:8766/ng/account/ACMEDEMO/home            (pack preloaded, like the extension does)
  open http://127.0.0.1:8766/ng/account/ACMEDEMO/home?nopack=1   (manual import path)

Only GET list endpoints, same as the real panel. User groups answer 403 on purpose, to show "Can't verify".
"""
import http.server, json, os, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORGS = ["default", "acme_payments", "acme_identity", "Platform_Team"]
PROJECTS = [("default_project", "default"), ("checkout_web", "acme_payments"), ("LedgerAPI", "acme_payments")]

def page(rows):
    return {"status": "SUCCESS", "data": {"content": rows, "totalPages": 1, "pageIndex": 0}}

SHELL = """<!doctype html><meta charset=utf-8><title>Mock Harness</title>
<body style="font-family:sans-serif;padding:24px"><h1>Mock Harness · account ACMEDEMO</h1>
<p>Stands in for a Harness tab. The script below does what background.js does: hand over the stored pack, then inject the engine and panel.</p>
<script>
(async function () {
  if (!/nopack=1/.test(location.search)) {
    var pack = await (await fetch('/dev/demo-pack.json')).json();
    window.__haCmPreload = { pack: pack, source: 'account' };
  }
  for (var f of ['commitments-engine.js', 'commitments-ui.js']) {
    await new Promise(function (ok) { var s = document.createElement('script'); s.src = '/ext/' + f; s.onload = ok; document.body.appendChild(s); });
  }
})();
</script>"""

DAY = 86400000
import time
NOW = int(time.time() * 1000)
# Discover endpoints: a half-configured account, so the panel shows yes / no / partial rows.
DISCOVER_GET = {
    "/gateway/ng/api/licenses/account": {"data": {"allModuleLicenses": {
        "CD": [{"status": "ACTIVE", "edition": "ENTERPRISE", "expiryTime": NOW + 200 * DAY}],
        "CI": [{"status": "ACTIVE", "edition": "ENTERPRISE", "expiryTime": NOW + 200 * DAY}],
        "STO": [{"status": "ACTIVE", "edition": "ENTERPRISE", "expiryTime": NOW + 20 * DAY}]}}},
    "/gateway/ng/api/authentication-settings": {"data": {"authenticationMechanism": "USER_PASSWORD", "twoFactorEnabled": False,
        "ngAuthSettings": [{"settingsType": "USER_PASSWORD", "loginSettings": {"userLockoutPolicy": {"enableLockoutPolicy": True}, "passwordExpirationPolicy": {"enabled": False}, "passwordStrengthPolicy": {"enabled": True}}}]}},
    "/gateway/authz/api/roleassignments": page([{"roleAssignment": {"principal": {"identifier": "admins", "type": "USER_GROUP"}, "roleIdentifier": "_account_admin", "resourceGroupIdentifier": "_all_account_level_resources"}},
        {"roleAssignment": {"principal": {"identifier": "jdoe", "type": "USER"}, "roleIdentifier": "_account_admin", "resourceGroupIdentifier": "_all_account_level_resources"}}]),
    "/gateway/resourcegroup/api/v2/resourcegroup": page([{"harnessManaged": True, "resourceGroup": {"identifier": "_all_account_level_resources", "name": "All Account Level Resources"}}]),
    "/gateway/ng/api/serviceaccount": {"data": [{"serviceAccount": {"identifier": "ci_bot", "name": "CI bot"}}]},
    "/gateway/ng/api/token/aggregate": page([{"token": {"name": "ci_bot_token", "validTo": NOW + 3650 * DAY * 3}}]),
    "/gateway/gitops/api/v1/agents": {"content": [], "totalPages": 1},
    "/gateway/pm/api/v1/policysets": [],
}
DISCOVER_POST = {
    "/gateway/ng/api/delegate-setup/listDelegates": {"resource": [{"groupName": "k8s-delegate", "activelyConnected": True, "delegateReplicas": [{}], "groupCustomSelectors": ["prod"]}]},
    "/gateway/ng/api/freeze/list": page([]),
    "/gateway/template/api/templates/list-metadata": page([]),
}

def per_scope(path, q):
    org, proj = q.get("orgIdentifier", [""])[0], q.get("projectIdentifier", [""])[0]
    if path == "/gateway/ng/api/connectors/listV2":
        if not org:
            return page([{"connector": {"identifier": "github", "name": "GitHub", "type": "Github"}, "status": {"status": "SUCCESS"}},
                         {"connector": {"identifier": "eks_prod", "name": "EKS prod", "type": "K8sCluster"}, "status": {"status": "FAILURE"}}])
        return page([])
    if path == "/gateway/ng/api/v2/secrets":
        return page([{"secret": {"identifier": "gh_pat", "name": "gh_pat", "type": "SecretText"}}] if not org else [])
    if path == "/gateway/pipeline/api/pipelines/list" and proj:
        return page([{"identifier": proj + "_deploy", "name": proj + " deploy", "modules": ["cd"], "storeType": "INLINE",
                      "executionSummaryInfo": {"lastExecutionStatus": "SUCCESS", "lastExecutionTs": NOW - 2 * DAY}}])
    if path == "/gateway/ng/api/servicesV2" and proj:
        return page([{"service": {"identifier": proj + "_svc", "name": proj, "yaml": "type: Kubernetes"}}])
    if path == "/gateway/ng/api/environmentsV2" and proj:
        return page([{"environment": {"identifier": "prod", "name": "prod", "type": "Production"}}, {"environment": {"identifier": "dev", "name": "dev", "type": "PreProduction"}}])
    return None

BARE = b"<!doctype html><meta charset=utf-8><title>Mock Harness tab</title><body>mock harness tab"

class H(http.server.BaseHTTPRequestHandler):
    def send(self, code, body, ct="application/json"):
        b = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code); self.send_header("content-type", ct); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path.startswith("/ng/account/") and "bare" in q:
            return self.send(200, BARE, "text/html")
        if u.path.startswith("/guide/") and ".." not in u.path:
            ct = "text/html" if u.path.endswith(".html") else "application/javascript"
            return self.send(200, open(os.path.join(ROOT, u.path[1:]), "rb").read(), ct)
        if u.path.startswith("/ng/account/"):
            return self.send(200, SHELL.encode(), "text/html")
        if u.path.startswith("/ext/") and ".." not in u.path:
            return self.send(200, open(os.path.join(ROOT, u.path[5:]), "rb").read(), "application/javascript")
        if u.path.startswith("/ui/") and ".." not in u.path:
            body = open(os.path.join(ROOT, u.path[4:]), "rb").read()
            if u.path.endswith(".html"):
                body = body.replace(b"<head>", b'<head><script src="/dev/chrome-stub.js"></script>', 1)
            ct = "text/html" if u.path.endswith(".html") else "text/css" if u.path.endswith(".css") else "application/json" if u.path.endswith(".json") else "application/javascript"
            return self.send(200, body, ct)
        if u.path == "/dev/chrome-stub.js":
            return self.send(200, open(os.path.join(ROOT, "dev", "chrome-stub.js"), "rb").read(), "application/javascript")
        if u.path == "/dev/demo-plan.json":
            return self.send(200, open(os.path.join(ROOT, "dev", "demo-plan.json"), "rb").read())
        if u.path == "/dev/demo-pack.json":
            return self.send(200, open(os.path.join(ROOT, "dev", "demo-pack.json"), "rb").read())
        if u.path == "/gateway/ng/api/organizations":
            return self.send(200, page([{"organization": {"identifier": o, "name": o}} for o in ORGS]))
        if u.path == "/gateway/ng/api/projects":
            return self.send(200, page([{"project": {"identifier": i, "name": i, "orgIdentifier": o}} for i, o in PROJECTS]))
        if u.path == "/gateway/ng/api/user-groups":
            return self.send(403, {"status": "ERROR"})
        if u.path == "/gateway/authz/api/roles":
            return self.send(200, page([{"role": {"identifier": "_project_viewer", "name": "Project Viewer"}}]))
        if u.path in DISCOVER_GET:
            return self.send(200, DISCOVER_GET[u.path])
        r = per_scope(u.path, q)
        if r is not None:
            return self.send(200, r)
        self.send(404, {})

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        self.rfile.read(int(self.headers.get("content-length") or 0))
        if u.path in DISCOVER_POST:
            return self.send(200, DISCOVER_POST[u.path])
        r = per_scope(u.path, q)
        if r is not None:
            return self.send(200, r)
        self.send(404, {})

    def log_message(self, *a):
        print(self.command, self.path, flush=True)

if __name__ == "__main__":
    http.server.HTTPServer(("127.0.0.1", 8766), H).serve_forever()
