## Improved

- Jira: a time series in panels and reports works for more than 10,000 issues too, per day or week
  over months: Jira counts them per interval instead of Kalzit reading each one. Data Center counts
  exactly, Jira Cloud only estimates.
- Jira: where a site answers only small pages, time series over many issues need fewer requests. On
  Jira Cloud that means estimated instead of exact numbers above about 3,000 issues. Narrow the time
  range or the filter to stay below, where Kalzit always reads the issues.
- Jira: a panel with estimated numbers says so below its drawing. That includes the open backlog on
  Jira Cloud, which has always started from an estimate.
- Jira: alert rules never switch to estimated numbers of created or resolved issues. On Jira Cloud,
  more than 10,000 issues stay an error, and the message now says what to do. On Data Center such
  rules now work, with exact numbers.
