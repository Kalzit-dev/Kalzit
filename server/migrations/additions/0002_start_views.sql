-- After migration 0073.
--
-- The views of the start page (docs/api/start.md): a person's own ones, and later the default of a
-- team or an organization. A view holds references and settings, never data or the titles of what it
-- refers to; what its owner may see is decided when it is read. Someone without a view of their own
-- follows the default and has no row.
--
-- The owner stands in a column per kind, not in one for all, so that the rows go with the person,
-- the team and the organization, also under a release that does not know the table.

CREATE TABLE IF NOT EXISTS start_views (
    id         TEXT PRIMARY KEY,
    org_id     TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    -- 'user', 'team' or 'org'.
    owner_kind TEXT NOT NULL,
    user_id    TEXT REFERENCES users (id) ON DELETE CASCADE,
    team_id    TEXT REFERENCES teams (id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    -- The order of a person's views.
    position   BIGINT NOT NULL,
    -- JSON, at most 64 KiB (`start::document`).
    doc        TEXT NOT NULL,
    -- Counts every save.
    version    BIGINT NOT NULL,
    -- The default it was made from: 'org', 'team', 'builtin', or NULL.
    based_on   TEXT,
    updated_at BIGINT NOT NULL,
    -- Who saved it last; only for the default of a team or an organization.
    updated_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    CHECK ((owner_kind = 'user' AND user_id IS NOT NULL AND team_id IS NULL)
        OR (owner_kind = 'team' AND team_id IS NOT NULL AND user_id IS NULL)
        OR (owner_kind = 'org' AND user_id IS NULL AND team_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS start_views_user_name ON start_views (org_id, user_id, name) WHERE owner_kind = 'user';
CREATE UNIQUE INDEX IF NOT EXISTS start_views_team ON start_views (org_id, team_id) WHERE owner_kind = 'team';
CREATE UNIQUE INDEX IF NOT EXISTS start_views_org ON start_views (org_id) WHERE owner_kind = 'org';
-- For the deletes above.
CREATE INDEX IF NOT EXISTS start_views_by_user ON start_views (user_id);
CREATE INDEX IF NOT EXISTS start_views_by_team ON start_views (team_id);
CREATE INDEX IF NOT EXISTS start_views_by_editor ON start_views (updated_by);
