## Fixed

- What could not be loaded says so, with "Try again", instead of reading as if nothing was there or
  as if you had no access: app pages, pinned dashboards, the dashboards behind a link by tag, the
  hints on the start page, the alerting history, alert rules, reports and saved analyses, and the
  pages of alerting and reports while the organization does not answer.
- The runs and the preview of a report that could not be loaded no longer say that the report does
  not exist, and the pages of one report keep the way back to the reports.
- The overview of an alert rule no longer says that nobody is told while the contact points are
  loading or could not be loaded.
- A copy of an alert rule or a report, or a rule made from a panel, no longer opens as an empty form
  when the original could not be read.
- A rule's page stays as it is when a refresh in the background fails, and says that the rule is not
  there once it was deleted or closed to you.
- A saved analysis opened without an organization says so instead of loading forever.
