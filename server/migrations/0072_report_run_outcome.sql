-- What each panel of a report run came to (Redesign089 D5): whether the PDF draws it, which CSV
-- files hold its tables and why it is missing or failed, as JSON (`reports::model::ReportOutcome`).
-- Titles, file names and reasons only, never values of the results; kept as long as the run
-- (`reports.history_retention_days`). NULL for runs that made nothing and for runs before it.

ALTER TABLE report_runs ADD COLUMN outcome TEXT;
