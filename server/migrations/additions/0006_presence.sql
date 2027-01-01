-- After migration 0073.
--
-- Who has a dashboard open right now, for several servers on one database (docs/api/live.md,
-- "Presence"). One row per live connection, written only while other servers run, renewed every 20
-- seconds and removed when the connection ends or 45 seconds after its last renewal: no history.
-- A server that runs alone keeps this in memory and leaves the table empty.

CREATE TABLE IF NOT EXISTS presence (
    id            TEXT PRIMARY KEY,
    dashboard_id  TEXT NOT NULL REFERENCES dashboards (id) ON DELETE CASCADE,
    user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- The server that holds the connection (`cluster_instances`).
    instance_id   TEXT NOT NULL,
    hidden        BIGINT NOT NULL DEFAULT 0,
    editing       BIGINT NOT NULL DEFAULT 0,
    since_ms      BIGINT NOT NULL,
    joined_ms     BIGINT NOT NULL,
    idle_since_ms BIGINT,
    panel_id      TEXT,
    phone         BIGINT NOT NULL DEFAULT 0,
    -- The database's time.
    seen_at       BIGINT NOT NULL
);

-- For the deletes above.
CREATE INDEX IF NOT EXISTS presence_by_dashboard ON presence (dashboard_id);
CREATE INDEX IF NOT EXISTS presence_by_user ON presence (user_id);
