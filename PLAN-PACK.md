# Plan pack — `harc.plan/1`

What HArc exports so the Call Companion can build today's agenda, track what the customer still
owes, and spot drift from the purchased package. It is a **second pack type** next to the
commitments pack (`harc.commitments/1`). Every section is optional; a pack must carry at least one
of `modules`, `milestones`, `package`. Unknown fields are ignored. It is plain JSON, stored locally.

```jsonc
{
  "schema": "harc.plan/1",
  "exportedAt": "2026-10-28T09:00:00Z",          // ISO-8601
  "engagement": {
    "customer": "Acme Corp",                      // required
    "harnessAccountId": "AbC123xYz",              // binds to the Harness account in the URL (optional -> any account)
    "harcEngagementId": "eng-123",                // optional
    "aeName": "Jordan Rivera",                    // optional, shown/tagged in the Slack post
    "aeSlackId": "U012ABCDE",                     // optional Slack member id, used for <@U…> tags
    "psEngineer": "Krish Mehta",                  // optional
    "slackChannel": "#acme-harness-onboarding"    // optional, display only
  },
  "package": {                                    // what was purchased
    "modules": [ { "code": "CI", "name": "Continuous Integration", "tier": "Enterprise" } ],
    "notes": "free text"
  },
  "modules": [                                    // HArc discovery progress, one per product module
    { "module": "CI", "answered": 14, "total": 22,
      "openQuestions": [
        { "id": "ci-cache-01", "text": "Which build cache backend do you use?",
          "owner": "customer",                    // "customer" | "ps"
          "blocking": true }                      // optional, default false
      ] }
  ],
  "milestones": [                                 // the next 2-3 months of work, HArc is source of truth
    { "id": "m1", "title": "ONBOARDING II - CD", "module": "CD",
      "dueDate": "2026-11-15",                    // YYYY-MM-DD
      "status": "in_progress",                    // not_started | in_progress | completed
      "percentComplete": 40,                      // optional 0-100
      "hoursBudget": 42, "hoursLogged": 17.5,     // optional
      "source": "harc" }                          // "harc" | "kantata"
  ]
}
```

Rules enforced by `validatePlan` in `companion-core.js` (the contract):
- `schema` must equal `harc.plan/1`; `engagement.customer` is required and non-empty.
- `modules[].module` non-empty string; `answered`/`total` non-negative integers, `answered <= total`.
- `openQuestions[].text` non-empty; `owner` is `customer` or `ps` (default `customer`).
- `milestones[].title` non-empty; `status` one of the three values; `dueDate` matches `YYYY-MM-DD`.
- Pack file size limit 2 MB (same as commitments packs).
