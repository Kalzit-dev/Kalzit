# Reports API

Scheduled PDF and CSV reports of a dashboard, sent by mail. What a report holds, how runs work and
the settings are described in the guide ([Reports](../guide/reports.md)); this page lists the
routes and the reasons they answer with. The types (`ReportInput`, `Report`, `ReportRun`,
`ReportOutcome`, `ReportPreview`, `ReportsStatus`, `SendNow`, `ReportTakeover`) are in
`ui/src/api/generated/shapes.ts`.

## Routes

| Method and path | Permission | What |
|---|---|---|
| `GET /api/orgs/{orgId}/reports` | `reports:read` | The reports on dashboards the caller can read, newest first (`Page<Report>`) |
| `POST /api/orgs/{orgId}/reports` | `reports:write` | Create (`ReportInput`); `201` with the report. The caller becomes the creator, whose current rights every run uses |
| `GET /api/orgs/{orgId}/reports/status` | `reports:read` | On or off (server and organization), mail set up, outside addresses and domains, limits; `panelOutcome: true` when the server answers the outcome per panel; `testRun: true` when the server offers "send only to me"; `takeover: true` when the server offers "take over" |
| `POST /api/orgs/{orgId}/reports/preview` | `reports:write` | A draft as PDF with the caller's rights; nothing is stored or sent; failing panels show their reason. With `?outcome=true` the answer is JSON (`ReportPreview`): the same PDF as base64, its pages and size in a mail, and the outcome per panel, and `fileId` |
| `GET /api/orgs/{orgId}/reports/preview/{fileId}` | `reports:write`, the person who had it drawn | The PDF of that preview again, for the frame that shows it. See "The preview's PDF" |
| `GET /api/orgs/{orgId}/reports/{reportId}` | `reports:read` | One report |
| `PUT /api/orgs/{orgId}/reports/{reportId}` | `reports:write`, creator or `org:write` | Change, with `version` (`409 version_conflict` with the current report otherwise). The report keeps its creator |
| `DELETE /api/orgs/{orgId}/reports/{reportId}` | `reports:write`, creator or `org:write` | Delete, with its runs |
| `POST /api/orgs/{orgId}/reports/{reportId}/send` | `reports:write`, creator or `org:write` | Queue a run now; `202` with the run |
| `POST /api/orgs/{orgId}/reports/{reportId}/test` | `reports:write`, creator or `org:write` | "Send only to me": queue a run of the report as saved whose only recipient is the caller; `202` with the run (`trigger: "test"`). See "Test runs" |
| `POST /api/orgs/{orgId}/reports/{reportId}/pause` | `reports:write` | Pause, with `{ "version" }` (`409 version_conflict` with the current report otherwise). Never checks the report's content, so it works on a report that could not be saved as it is; answers the report. A report already paused is answered as it is: no new version, no audit entry |
| `POST /api/orgs/{orgId}/reports/{reportId}/resume` | `reports:write`, creator or `org:write` | Resume, with `{ "version" }`. Checks the report as an update would (panels, rights, recipients) and answers with the same reasons when it cannot run; answers the report. Members among the recipients who left the organization are removed from the report instead of refusing it (the audit entry counts them); a report already running is answered as it is |
| `POST /api/orgs/{orgId}/reports/{reportId}/takeover` | `reports:write` | "Take over" a suspended report someone else created, with `{ "version" }`: the caller becomes its creator, and it runs with their rights from now on. Answers `ReportTakeover` (the report and `recipientsRemoved`). See "Takeover" |
| `GET /api/orgs/{orgId}/reports/{reportId}/runs` | `reports:read` | The runs, newest first (`Page<ReportRun>`), each with its outcome per panel |
| `GET`, `POST /api/reports/unsubscribe/{token}` | public | The unsubscribe page and the one-click unsubscribe (RFC 8058) of outside addresses |

A report runs and mails with its creator's rights, so only the creator and organization admins
(`org:write`) change, resume, send or delete it; others with `reports:write` get `403 forbidden`,
reason `reports.not_owner`, and may still pause it.

## Recipients and their addresses

Every answer that carries a report (list, detail, create, change, pause, resume, takeover, and the
`current` report of a `409 version_conflict`) shows the recipients' addresses under the same rule as
the lists of a team's members (docs/api/access.md): with `users:read`. Without it a member has the
name and an empty `email`, and an outside address is shortened (`j…@example.com`) and carries a
`key`. This holds for the report's creator too. The runs hold counts only, never an address.

An update sends members by `userId` and a shortened address by its key (`{ "key": "…" }`), which
keeps the address as stored and is checked like the address itself. A key counts only for an
address on this report: another one is refused with `reports.recipient_unknown`, or with
`409 version_conflict` when the update started from an older version.

An address (`email`) of a member is refused with `reports.recipient_is_account` when the caller has
`users:read`, unless the report has it already; otherwise it is taken like any other. The rules for
members hold for it at every run: read rights on the dashboard, and `data:export` for CSV files. An
address that stops being a member's gets nothing until it is taken off the report and added again.
`skippedRecipients` is a number only: a run names neither the recipients left out nor a reason.

## Takeover

A suspended report stops until its creator's rights return. Someone else with `reports:write`
may take it over instead (board Redesign089, frame 8), so it runs again with their rights:

- Only a suspended report (`409 conflict`, `reports.takeover_not_suspended` otherwise) that the
  caller did not create (`reports.takeover_own`). Like every route of a report, it answers `404`
  to a caller who cannot read the report's dashboard. The worker suspends and resumes a report
  without a new version, so whether it is still suspended is checked by the write itself: a
  report the worker resumed in the meantime answers `reports.takeover_not_suspended`, one
  someone changed answers `version_conflict`.
- The caller is checked as a run checks its creator: `reports:write`, read on the dashboard, the
  data sources the report's values pick (`reports.takeover_no_source`) and, for CSV files,
  `data:export` (`reports.takeover_no_export`); all `403 forbidden`. `reports.takeover_no_dashboard`
  comes only from a race: a caller who cannot read the dashboard gets `404` before this check,
  so it answers only when the caller lost read on the dashboard between the two.
- A running report needs a next run: when its schedule or time zone gives none any more, the
  takeover is refused (`409 conflict`, `reports.takeover_schedule_invalid`) and the report stays
  suspended.
- In one transaction on the `version` the caller saw (`409 version_conflict` with the current
  report otherwise): creator and owner become the caller, the suspension ends, members among
  the recipients who left or cannot read the dashboard and outside addresses the organization no
  longer allows are removed (`recipientsRemoved` counts them), and the version goes up. A paused
  report stays paused. The audit entry `report.taken_over` names the previous and the new owner.
- After the answer the previous creator, while still a member with a mail address, gets one
  short mail; it is sent in the background, and when it cannot be sent the takeover stands and
  the server logs it.

## Test runs

"Send only to me" (Redesign089 D6) runs the report exactly as saved, with its creator's current
rights like every run, and mails it only to the person who asked:

- Only those who may send the report (its creator or `org:write`) and who are a person with a
  mail address (no service account, `reports.test_needs_person`). Like every route of a report,
  it answers `404` to a caller who cannot read the report's dashboard, so a test is never queued
  for someone the run would leave out; `reports.disabled` and `reports.mail_not_configured` as
  for "send now".
- The caller follows the recipient rule, checked again at the run like any member among the
  recipients: still an active member who can read the dashboard, CSV files only with
  `data:export`. Their own address is used; the report's recipients get nothing. When the caller
  lost the dashboard or left between the request and the run, the run fails with
  `reports.no_recipients` and nothing is sent.
- The run uses the creator's rights, also when an organization admin tests another person's
  report: the admin gets what the creator's report shows, and needs read rights on the dashboard
  like any recipient. A creator without the rights the report needs makes the test run
  `suspended` (`reports.creator_no_permission`), while the report itself stays as it is.
- At most 5 test runs per report, person and hour (`429`, `reports.test_rate_limited`, with
  `Retry-After` until the oldest counted test is an hour old); another person's tests count
  separately. They count towards `reports.max_runs_per_org_hour` like every run.
- Among the runs with `trigger: "test"` and `triggeredBy`. A failed test run is not tried again
  after five minutes, and one interrupted by a server stop ends as `failed`
  (`reports.interrupted`) instead of being queued again. The creator gets no failure mail, and a
  test run neither suspends the report nor ends a suspension: a successful test of a suspended
  report leaves it suspended. Each test run is audited (`report.test_sent`), without the address.

Run errors (`ReportRun.error.code`) and the reason of a suspension (`Report.suspended.code`) use
the same reasons as the routes. A failed query keeps only its code and a log id in the run
(`the query failed; the server log names the cause under <id>`), never the source's own text, as
recipients, run history and the failure mail need no rights on the source.

## Variables

`variables` holds the report's own values. A variable it leaves out takes the value the dashboard
opens with: the saved one (`current`), else "All" where it is offered (`includeAll`), else its
first option (every option with `multi` and `allByDefault`), a switch its off value. A query
variable without a saved value gets its first option at every run and preview from its stored
options query, after its regex, order and fixed options, over the report's time range and with the
rights of the creator (in a preview: the caller), who must also hold `datasources:query` on the
query's source. Variables whose queries use other variables are read after those. Only the
variables the report's panels use are read; the values are the same for all of its panels. A
panel that uses a variable without a value fails with the reason (`variables.no_options`,
`variables.options_failed`, `variables.options_forbidden`).

## One CSV file

`csvOneFile` (`ReportInput`, optional, `false` by default; `Report`) puts every table of the report into
one CSV file named like the report, instead of one file per table (guide, "How the files look"). It
counts only with `csv` among `formats`: without it the report is stored and answered with `false`. An
update without the field turns it off, as an update always sends the whole report. In the outcome
`csvFile` and each panel's `csv` then name that one file. The file is written up to
`reports.max_attachment_bytes` and no further; a run beyond it fails with
`reports.attachment_too_large`. The option stands in a table of its own, `report_csv_options`
(`server/migrations/additions/0004_report_csv_options.sql`), so that 0.9.1 still reads the report.

## Outcome per panel

A preview with `?outcome=true` and every run that got as far as its panels carry an outcome
(`ReportOutcome`, Redesign089 D5): for each panel in the report's order its id, its title, the
result `included`, `leftOut` or `failed`, whether the PDF draws it (`pdf`), the CSV files with its
tables (`csv`, inside `csvFile` when that is a zip) and the reason when it is missing from a file
or failed (`reason`, a reason of the table below with an English text and, where the table names
them, `params`). The renderers work it
out from what they draw and write; it holds titles, file names and reasons, never a value of the
results.

- `included`: in every file the report made. A text panel in the PDF counts, as it holds no
  table.
- `leftOut`: drawn as a placeholder in the PDF (`reports.panel_removed`,
  `reports.panel_no_queries`, `reports.no_data`, `reports.no_slice`, `reports.shape_mismatch`) or
  missing from the CSV files (`reports.csv_needs_projection`, `reports.csv_no_table`).
- `failed`: its query or steps failed. The preview shows the reason in its place; a run fails as a
  whole, its outcome has `made: false` and says for the other panels what they would have been.
  The preview's outcome says the same: `made` is `false` when a panel failed, as a run of the
  draft would send nothing, while the preview's PDF and its file names are still there.

The CSV part of the outcome follows the report's formats. At a run, recipients without
`data:export` get the PDF only, and a run whose recipients may all not export makes no CSV at
all; the preview cannot know that, so it can plan CSV files such a run leaves out. A run's own
outcome says what the run made.

The preview with `?outcome=true` carries the PDF as base64 in the JSON answer and is not refused
above `reports.max_attachment_bytes`: `attachmentBytes` says how large the files would be in a
mail, so the editor can warn before a run fails with `reports.attachment_too_large`. The panels'
results are held within the same budget as at a run.

## The preview's PDF

The answer with `?outcome=true` names a `fileId`: for five minutes
`GET /api/orgs/{orgId}/reports/preview/{fileId}` answers the same PDF, so that a page of Kalzit can
show it in a frame (Safari shows no PDF there that the page made itself). Only this answer may be
framed, and only by Kalzit (`Content-Security-Policy: default-src 'none'; frame-ancestors 'self'`);
it is never cached (`Cache-Control: private, no-store`).

Every request needs `reports:write` and the session or token of whoever had the preview drawn, and
checks the draft again with the rights of now: the dashboard, the data sources its values pick,
`data:export` for CSV, reports turned on; the panels' queries are not run or checked again. When one of them is missing the answer is that refusal,
and the file is dropped. Anyone else, an address whose time is over and one another server gave out
answer `404`.

The file lives in the memory of the server that drew it, never on disk or in the database: at most
three per person and organization, 32 MB each and 128 MB together, the oldest going first. A larger
file has no address (`fileId: null`), and the UI then shows its own copy. The draft's recipients
and description are not kept with it.

A reverse proxy must not add `X-Frame-Options: DENY` to this answer or replace its
`Content-Security-Policy`; the frame then stays empty (`SAMEORIGIN` is fine).

## How long outcomes are kept

A run keeps its outcome as long as the run itself (`reports.history_retention_days`); the files
are never kept. Runs that made nothing (skipped, suspended, results too large) and runs before
0.8.9 have none (`null`). Who may read the runs reads the outcome: the same rights as the report.

## Reasons

As in docs/api/datasources.md, "Reasons": `reason` and `params` next to `code`, translated by the
UI, with `message` as the English fallback.

| Reason | Params | When |
|---|---|---|
| `reports.name_required` | | the report has no name |
| `reports.dashboard_unknown` | | the dashboard does not exist or the caller cannot read it |
| `reports.panels_invalid` | | `panelIds` is empty, too long or names a panel twice |
| `reports.panel_unknown` | `panelId` | `panelIds` names a panel the dashboard does not have |
| `reports.time_invalid_range` | | a time of the range is not like `now`, `now-7d`, `now-1d/d` or a date |
| `reports.time_unit_unsupported` | | the range uses fiscal years or quarters |
| `reports.time_range_reversed` | | the range ends before it starts |
| `reports.time_zone_invalid` | | `timeZone` is not a time zone name |
| `reports.time_invalid` | | a schedule's time of day is not like `08:00` |
| `reports.weekdays_invalid` | | a weekly schedule names no day |
| `reports.day_invalid` | | a monthly schedule's day is not 1 to 31 |
| `reports.cron_invalid` | | the cron expression does not have five valid fields |
| `reports.schedule_never` | | the schedule never runs |
| `reports.schedule_too_frequent` | | the schedule runs more often than every 15 minutes |
| `reports.formats_invalid` | | no format, or one twice |
| `reports.csv_needs_export` | | `403 forbidden`: CSV files without `data:export` |
| `reports.not_owner` | | `403 forbidden`: a change, resume, send or delete of a report by someone who neither created it nor has `org:write` |
| `reports.takeover_not_suspended` | | `409 conflict`: a takeover of a report that is not suspended |
| `reports.takeover_own` | | `409 conflict`: a takeover of a report the caller created |
| `reports.takeover_no_permission` | | `403 forbidden`: the caller may not take over a report (no `reports:write` in the background check) |
| `reports.takeover_no_dashboard` | | `403 forbidden`: the caller cannot read the report's dashboard; only on a race, since such a caller gets `404` first |
| `reports.takeover_schedule_invalid` | | `409 conflict`: the report's schedule or time zone gives no next run; it stays suspended |
| `reports.takeover_no_source` | | `403 forbidden`: the caller may not query a data source the report's values pick, or it is gone |
| `reports.takeover_no_export` | | `403 forbidden`: the report has CSV files and the caller lacks `data:export` |
| `reports.recipients_required` | | the report has no recipient |
| `reports.too_many_recipients` | `max` | more recipients than `reports.max_recipients` |
| `reports.recipient_invalid` | `index` | a recipient has neither or both of `userId` and `email`, and no `key` |
| `reports.recipient_unknown` | `index` | a `userId` is no active member of the organization, or a `key` names no address of this report |
| `reports.recipient_no_access` | `index`, `name` | a member cannot read the dashboard |
| `reports.recipient_duplicate` | `index` | a recipient is listed twice |
| `reports.recipient_technical` | `index` | a technical account that is not a recipient of this report already (docs/api/access.md, "Technical accounts") |
| `reports.recipient_email_invalid` | `index` | an address is not a mail address |
| `reports.recipient_is_account` | `index` | an address belongs to a member and the caller has `users:read`; list the person by `userId` |
| `reports.external_not_allowed` | `index` | the organization sends reports to its members only |
| `reports.external_domain_not_allowed` | `index` | the address is not in an allowed mail domain |
| `reports.external_needs_public_url` | `index` | outside addresses need `server.public_url` for their unsubscribe link |
| `reports.version_required` | | an update without `version` |
| `reports.too_many` | `max` | `409 conflict`: the organization has as many reports as it may |
| `reports.disabled` | | `409 conflict`: reports are off for the server or the organization; also a queued run then |
| `reports.mail_not_configured` | | `409 conflict`: "send now" without a mail server |
| `reports.rate_limited` | | `429`: "send now" or a test run beyond `reports.max_runs_per_org_hour`; a scheduled run is then skipped |
| `reports.test_rate_limited` | `max` | `429`: more than 5 test runs of one report by one person within an hour |
| `reports.test_needs_person` | | `403 forbidden`: a test run asked for by a service account, which has no mailbox |
| `reports.results_too_large` | `max` | `413`: the panels' results exceed what a report may hold |
| `reports.creator_gone` | | suspended: the creator is no active member any more |
| `reports.creator_no_permission` | | suspended: the creator lost `reports:write` |
| `reports.creator_no_dashboard` | | suspended: the creator cannot read the dashboard, or it is in the trash |
| `reports.creator_no_source` | | suspended: the creator may no longer query a data source the report's values pick for a data source variable, or it is in the trash or of another kind |
| `reports.creator_no_export` | | suspended: the creator lost `data:export`, which CSV files need |
| `reports.dashboard_unavailable` | | run failed: the dashboard is gone |
| `reports.panel_link_missing` | | run failed: a panel's library panel or saved analysis is gone |
| `reports.query_missing` | | run failed: a query gave no answer |
| `variables.no_options` | `name` | a panel failed: a variable the report leaves open has no saved value and nothing to choose from (its options query found nothing); also when it is only needed by another variable's options query |
| `variables.options_failed` | `name`, `id` | a panel failed: that options query failed; `id` finds the cause in the server log |
| `variables.all_options_failed` | `name`, `id` | a panel failed: the options query of a variable at "All" failed |
| `variables.options_forbidden` | `name` | a panel failed: the creator may not query the data source of that options query |
| `reports.render_failed` | | run failed: the PDF or zip file could not be made, or rendering took too long |
| `reports.attachment_too_large` | | run failed: the files are larger than `reports.max_attachment_bytes` in the mail |
| `reports.nothing_to_send` | | run failed: no PDF and no table for CSV |
| `reports.no_recipients` | | run failed: no recipient may receive the report now |
| `reports.all_refused` | | run failed: the mail server refused every recipient |
| `reports.internal` | | run failed: a fault on the server (in its log) |
| `reports.interrupted` | | run failed: the server stopped while the report was made |
| `reports.recipients_left_out` | | a partial run: some recipients were left out |
| `reports.missed` | | skipped: the scheduled time passed while no server ran |
| `reports.queue_late` | | skipped: the run waited more than 15 minutes for its turn |
| `reports.panel_removed` | | a PDF placeholder: the panel is no longer on the dashboard |
| `reports.panel_no_queries` | | a PDF placeholder: the panel has no query |
| `reports.no_data` | | a PDF placeholder: no data in the time range |
| `reports.no_slice` | | a PDF placeholder: no slice of a pie has a value above zero |
| `reports.shape_mismatch` | | a PDF placeholder: the result's shape does not fit the panel type |
| `reports.csv_needs_projection` | | a panel left out of the CSV files: documents, a graph or a trace without a step to a table |
| `reports.csv_no_table` | | outcome of a CSV-only report: a text panel holds no table, so it is in no file |
