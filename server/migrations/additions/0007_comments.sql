-- After migration 0073.
--
-- Comments on dashboards and their panels (docs/api/comments.md). They belong to the dashboard, not
-- to one of its versions: they go to the trash and come back with it, and are deleted with it.

CREATE TABLE IF NOT EXISTS comments (
    id           TEXT PRIMARY KEY,
    org_id       TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    dashboard_id TEXT NOT NULL REFERENCES dashboards (id) ON DELETE CASCADE,
    -- The comment that opened the thread; NULL on that one itself.
    thread_id    TEXT REFERENCES comments (id) ON DELETE CASCADE,
    -- On the first comment of a thread: the panel it is about (NULL: the whole dashboard), the
    -- panel's title in the last version that had it, and the time or span it is about.
    panel_id     TEXT,
    panel_title  TEXT,
    from_ms      BIGINT,
    to_ms        BIGINT,
    -- NULL once the account was deleted.
    author_id    TEXT REFERENCES users (id) ON DELETE SET NULL,
    -- Markdown; people and teams are mentioned by id, never by name.
    body         TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    edited_at    BIGINT,
    -- On the first comment: when the thread was marked as done, and by whom.
    resolved_at  BIGINT,
    resolved_by  TEXT REFERENCES users (id) ON DELETE SET NULL,
    -- A deleted first comment with replies stays as a line without text.
    deleted_at   BIGINT,
    deleted_by   TEXT REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS comments_by_dashboard ON comments (dashboard_id, created_at);
CREATE INDEX IF NOT EXISTS comments_by_thread ON comments (thread_id);
CREATE INDEX IF NOT EXISTS comments_by_author ON comments (author_id);

-- Who a comment mentions, one of the two.
CREATE TABLE IF NOT EXISTS comment_mentions (
    id         TEXT PRIMARY KEY,
    comment_id TEXT NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
    user_id    TEXT REFERENCES users (id) ON DELETE CASCADE,
    team_id    TEXT REFERENCES teams (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS comment_mentions_by_comment ON comment_mentions (comment_id);
CREATE INDEX IF NOT EXISTS comment_mentions_by_user ON comment_mentions (user_id);
CREATE INDEX IF NOT EXISTS comment_mentions_by_team ON comment_mentions (team_id);
