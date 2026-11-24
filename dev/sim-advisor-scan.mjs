// A synthetic Enterprise Advisor scan of the simulated account, in the shape advisor.js saves to
// localStorage["ha_last_scan_v1"]: rubric check scores, prioritised initiatives, delivery
// velocity and resource counts. The simulator page seeds it so arc/advisor-audit.js has a scan
// to summarise without running the real advisor against a real account.
import { ACCOUNT_ID } from "./sim-account.mjs";

const SCORES = {
  gr_opa_policies: 0, gr_policy_sets: 0, gr_freeze_windows: 35, gr_webhook_triggers: 70, gr_notifications: 60, gr_approvals: 85, gr_itsm_approvals: 20, gr_audit_trail: 40,
  pipeline_templates: 90, pipeline_flexible_tpl: 55, pipeline_failure_strategy: 65, pipeline_input_sets: 80,
  cd_native_steps: 92, cd_deployment_strategy: 70, cd_rollback: 85, cd_verification: 25, cd_multi_env_stages: 88,
  ci_no_dind: 80, ci_cache_intelligence: 45, ci_test_intelligence: 20,
  sto_sast: 50, sto_sca: 40, sto_secret_scan: 30,
  rbac_custom_roles: 70, rbac_user_groups: 88, rbac_service_accounts: 60, rbac_sso: 95,
  account_orgs: 82, account_projects: 75, account_secrets_manager: 90, account_delegates: 85,
};

export function simAdvisorScan(now = Date.now()) {
  const scores = Object.fromEntries(Object.entries(SCORES).map(([id, score]) => [id, { score, evidence: "simulated", recommendation: "" }]));
  return {
    v: "6.6.19",
    ts: now,
    acct: ACCOUNT_ID,
    href: "",
    D: {
      account_id: ACCOUNT_ID,
      generated_at: now,
      org_count: 2,
      project_count: 4,
      pipeline_count: 9,
      template_count: 3,
      delegate_count: 2,
      service_count: 6,
      environment_count: 5,
      scores,
      initiatives: [
        { title: "Adopt OPA policy sets on production pipelines", severity: "critical", business_impact: "No guardrail stops an unapproved change reaching production." },
        { title: "Stream the audit trail to the SIEM", severity: "high", why: "Change evidence for PCI lives only in the Harness UI." },
        { title: "Move ITSM approvals into the CD stages", severity: "medium", fix: "Add Jira approval steps before prod stages." },
      ],
      velocity_analysis: { deploys_per_day: 3.4, prod_deploys_per_day: 1.2, prod_deploys: 36, prod_failed: 5, change_failure_rate: 13.9, p50_lead_time_ms: 5.5 * 3600000 },
    },
  };
}
