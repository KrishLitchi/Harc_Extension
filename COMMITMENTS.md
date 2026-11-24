# Commitments check

Compares a Commitments Pack (confirmed, structured answers exported from HArc) with the live
Harness account. Open it from the popup: **Commitments check**. Read-only: GET requests to
`/ng/api/organizations`, `/ng/api/projects`, `/ng/api/user-groups` and `/authz/api/roles` only.
This does not apply to the existing audit (`advisor.js`), which has its own write path.

## Pack format (`harc.commitments/1`)

See `samples/commitments-pack.sample.json`. Each commitment has `id`, `kind`, `title`, `rule`,
optional `scope`, `internalNote` (hidden in customer-safe view) and `source`
(`module`, `questionId`, `answer`, `confirmedBy`, `confirmedAt`).
Set `engagement.harnessAccountId` so a pack cannot be checked against the wrong customer by accident.

| kind | rule | reads |
|---|---|---|
| `org_naming` | `pattern`, optional `field` (`identifier`/`name`), `ignore[]` | orgs |
| `orgs_expected` | `identifiers[]`, optional `allowAdditional` (default true) | orgs |
| `org_count_max` | `max` | orgs |
| `project_naming` | as `org_naming`; optional `scope.org` | projects |
| `projects_expected` | `identifiers[]`; needs `scope.org` | projects |
| `user_group_naming`, `user_groups_expected` | as above | account-level user groups |
| `custom_roles_expected` | `identifiers[]` | account-level roles |

Patterns match the whole value (no `^`/`$` needed). The `default` org, `default_project`, and
built-in `_…` groups and roles are ignored.

## Statuses

Matches · Drifted (something present contradicts the commitment) · Not yet built (missing, not a
contradiction) · Can't verify (the login cannot read it).
Results reflect what the signed-in user can see.

## Not yet verified

Endpoint response shapes follow Harness NG API conventions but were tested only against a mock server,
not a live account. Project- and org-scoped user groups and roles are not read yet.
