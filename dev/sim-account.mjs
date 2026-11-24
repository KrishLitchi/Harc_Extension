// The simulated Harness account for the Arc Sync demo (engagement northwind-payments-2026q4,
// customer "Northwind Payments", account NWPAYDEMO01). Every row here is shaped like the Harness
// REST response row the REAL arc/harness-inventory.js maps, so the extension code runs unchanged.
//
// Drift on purpose (the demo story):
// - org identifier `Platform_Engineering` where Arc's naming gives `platform_engineering`
// - `shared_services` lives under `Platform_Engineering`
// - `production` environment typed PreProduction
// - `ledger` project, `sre_oncall` user group and the freeze window are missing
// - 3 of 5 pipelines are INLINE although Git storage was agreed
// - GitHub connector on a PAT, only harnessSecretManager, username/password login,
//   one disconnected delegate, no enabled policy set, two connectors at account scope,
//   audit streaming unreadable (403)
// - unplanned: project `sandbox_tmp`, connector `old_dockerhub`

export const ACCOUNT_ID = "NWPAYDEMO01";

const acct = {};
const pe = { org: "Platform_Engineering" };
const pay = { org: "payments" };
const checkout = { org: "payments", project: "checkout_api" };
const shared = { org: "Platform_Engineering", project: "shared_services" };

function scoped(scope, row) {
  return { scope, row };
}

function pipeline(identifier, name, storeType, status) {
  return {
    identifier,
    name,
    storeType,
    modules: ["cd"],
    executionSummaryInfo: { lastExecutionStatus: status },
  };
}

function envRow(scope, identifier, name, type) {
  return scoped(scope, {
    environment: {
      identifier,
      name,
      type,
      orgIdentifier: scope.org,
      projectIdentifier: scope.project,
    },
  });
}

export function initialAccount() {
  return {
    account: { name: "Northwind Payments", companyName: "Northwind Payments" },
    licenses: { CD: [{ status: "ACTIVE" }], CI: [{ status: "ACTIVE" }], STO: [{ status: "EXPIRED" }] },
    auth: {
      authenticationMechanism: "USER_PASSWORD",
      ngAuthSettings: [{ settingsType: "USER_PASSWORD" }],
      twoFactorEnabled: false,
    },
    userCount: 37,
    orgs: [
      scoped(acct, { organization: { identifier: "default", name: "default", description: "" } }),
      scoped(acct, {
        organization: { identifier: "Platform_Engineering", name: "Platform Engineering", description: "" },
      }),
      scoped(acct, { organization: { identifier: "payments", name: "Payments", description: "" } }),
    ],
    projects: [
      scoped(pe, {
        project: { orgIdentifier: "Platform_Engineering", identifier: "shared_services", name: "shared_services", modules: ["CD", "CI"] },
      }),
      scoped(pay, {
        project: { orgIdentifier: "payments", identifier: "checkout_api", name: "checkout_api", modules: ["CD", "CI"] },
      }),
      scoped(pay, {
        project: { orgIdentifier: "payments", identifier: "sandbox_tmp", name: "sandbox_tmp", modules: ["CD"] },
      }),
    ],
    userGroups: [
      scoped(acct, { identifier: "_account_all_users", name: "All Account Users", users: ["u1", "u2", "u3"], harnessManaged: true }),
      scoped(acct, { identifier: "platform_admins", name: "platform_admins", users: ["u1", "u2"], ssoLinked: false }),
      scoped(acct, { identifier: "payments_devs", name: "payments_devs", users: ["u3", "u4", "u5"], ssoLinked: false }),
    ],
    roles: [
      scoped(acct, { role: { identifier: "_account_admin", name: "Account Admin" }, harnessManaged: true }),
      scoped(acct, { role: { identifier: "_account_viewer", name: "Account Viewer" }, harnessManaged: true }),
    ],
    resourceGroups: [
      scoped(acct, {
        resourceGroup: {
          identifier: "_all_account_level_resources",
          name: "All Account Level Resources",
          resourceFilter: { includeAllResources: true },
        },
        harnessManaged: true,
      }),
    ],
    roleAssignments: [
      scoped(acct, {
        roleAssignment: {
          identifier: "ra_platform_admins",
          roleIdentifier: "_account_admin",
          resourceGroupIdentifier: "_all_account_level_resources",
          principal: { type: "USER_GROUP", identifier: "platform_admins", scopeLevel: "account" },
          managed: false,
          disabled: false,
        },
      }),
    ],
    connectors: [
      scoped(acct, {
        connector: { identifier: "harnessSecretManager", name: "Harness Built-in Secret Manager", type: "GcpKms", spec: {} },
        status: { status: "SUCCESS" },
      }),
      scoped(acct, {
        connector: {
          identifier: "github",
          name: "github",
          type: "Github",
          spec: {
            authentication: { type: "Http", spec: { type: "UsernameToken" } },
            apiAccess: { type: "Token" },
            delegateSelectors: [],
            executeOnDelegate: false,
          },
        },
        status: { status: "SUCCESS" },
      }),
      scoped(acct, {
        connector: {
          identifier: "old_dockerhub",
          name: "old_dockerhub",
          type: "DockerRegistry",
          spec: { auth: { type: "UsernamePassword" }, delegateSelectors: [] },
        },
        status: { status: "FAILURE" },
      }),
      scoped(checkout, {
        connector: {
          identifier: "checkout_k8s",
          name: "checkout_k8s",
          type: "K8sCluster",
          spec: { credential: { type: "InheritFromDelegate" }, delegateSelectors: ["nw-k8s-delegate"] },
        },
        status: { status: "FAILURE" },
      }),
    ],
    secrets: [
      scoped(acct, {
        secret: { identifier: "github_pat", name: "github_pat", type: "SecretText", spec: { secretManagerIdentifier: "harnessSecretManager" } },
      }),
      scoped(checkout, {
        secret: { identifier: "db_password", name: "db_password", type: "SecretText", spec: { secretManagerIdentifier: "harnessSecretManager" } },
      }),
    ],
    delegates: [
      scoped(acct, {
        groupName: "nw-k8s-delegate",
        delegateType: "KUBERNETES",
        activelyConnected: false,
        delegateInstanceDetails: [],
        groupVersion: "25.09.86000",
        groupImplicitSelectors: { "nw-k8s-delegate": "GROUP_NAME" },
      }),
    ],
    environments: [
      envRow(checkout, "dev", "dev", "PreProduction"),
      envRow(checkout, "qa", "qa", "PreProduction"),
      envRow(checkout, "staging", "staging", "PreProduction"),
      envRow(checkout, "production", "production", "PreProduction"),
    ],
    services: [
      scoped(checkout, {
        service: { identifier: "checkout_service", name: "checkout_service", orgIdentifier: "payments", projectIdentifier: "checkout_api" },
      }),
    ],
    pipelines: [
      scoped(checkout, pipeline("build_and_deploy", "build_and_deploy", "REMOTE", "Success")),
      scoped(checkout, pipeline("hotfix_deploy", "hotfix_deploy", "INLINE", "Failed")),
      scoped(checkout, pipeline("db_migrate", "db_migrate", "INLINE", "Success")),
      scoped(shared, pipeline("golden_ci", "golden_ci", "REMOTE", "Success")),
      scoped(shared, pipeline("infra_bootstrap", "infra_bootstrap", "INLINE", null)),
    ],
    templates: [
      scoped(acct, { identifier: "k8s_rolling_deploy", name: "k8s_rolling_deploy", versionLabel: "v1", templateEntityType: "Stage", storeType: "REMOTE" }),
      scoped(acct, { identifier: "ci_build_push", name: "ci_build_push", versionLabel: "v2", templateEntityType: "Stage", storeType: "REMOTE" }),
    ],
    freezeWindows: [],
    policies: [scoped(acct, { identifier: "require_approval", name: "require_approval" })],
    policySets: [
      scoped(acct, { identifier: "pipeline_guardrails", name: "pipeline_guardrails", type: "pipeline", action: "onrun", enabled: false }),
    ],
    serviceAccounts: [],
    forbidden: { "/audit/api/streaming-destinations": "Missing permission core_streamingDestination_view on Account" },
  };
}
