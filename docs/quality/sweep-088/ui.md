# 0.8.8 sweep: UI findings

Findings of the UI crawler (`ui/e2e/crawl.spec.ts`, plan section 2.1). The detector's known-list
entry names the id; removing the entry is part of the fix PR.

| Id | Detector | Where | Severity | Proposed fix | Status |
|---|---|---|---|---|---|
| SW-UI-1 | reach (page holds still) | `/settings/profile`, `/settings/transfer`, `/settings/my-shares` in the states error (500) and forbidden (403), all themes, widths and languages seen: when `GET /api/orgs/{orgId}` fails, the page starts it again without end (about 60 times a second; 400 to 1500 starts in 15 s), on the profile page together with `GET /api/me/sessions` and `GET /api/orgs/{orgId}/team-context`. The loop shows in most runs but not in all (a race: in two nightly runs 3 or 4 of the 4 variants per page and state, on `/settings/my-shares` 0 to 4), so no known-list entry can hold it and the full stage's error state stays red until it is fixed. A person whose organization refuses them (removed, rules) sends this load to the server while the page is open. | medium | Find the observer that mounts anew after each failed fetch: a new observer of an errored query refetches on mount (`retryOnMount`), and the settings frame's section list (`section.visible(access)` from `useOrgPermissions`) changes between "loading" and "failed". Keep the tree stable while the org query fails, or give `orgQuery` `retryOnMount: false`; a unit test mounts the frame with a failing org query and counts the requests. | not fixed: found by S3 (#S3); the fix PR merges before S3 |
