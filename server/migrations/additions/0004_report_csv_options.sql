-- After migration 0073.
--
-- How a report writes its CSV files (docs/guide/reports.md), next to `reports.formats`: the release
-- before reads a format it does not know as no format at all, and a table of its own it does not
-- see. A report with the defaults has no row.

CREATE TABLE IF NOT EXISTS report_csv_options (
    report_id TEXT PRIMARY KEY REFERENCES reports (id) ON DELETE CASCADE,
    -- 1: every query in one file, their rows one below the other. 0: one file per query.
    one_file  BIGINT NOT NULL DEFAULT 0
);
