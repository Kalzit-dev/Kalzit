-- After migration 0073.
--
-- How a dashboard takes part in the selection (a click in one panel filters the others): one row
-- for the dashboard (`panel_id` is empty) and one per panel that differs from the default. The
-- dashboard's model is unchanged, since the release before refuses fields it does not know.
--
-- Nothing here blocks or limits anything the release before would have to respect: it has no
-- selection, so a field released here gives nobody anything there.

CREATE TABLE IF NOT EXISTS dashboard_selection (
    dashboard_id TEXT NOT NULL REFERENCES dashboards (id) ON DELETE CASCADE,
    panel_id     TEXT NOT NULL,
    -- JSON (`selection::settings`).
    doc          TEXT NOT NULL,
    PRIMARY KEY (dashboard_id, panel_id)
);
