-- After migration 0073.
--
-- Starred saved analyses, as `dashboard_stars` (0008): personal, gone with the analysis, the user or
-- the organization. What a user may see is decided when the rows are read, so a star of an analysis
-- they lost access to is hidden at once and comes back with the access.

CREATE TABLE IF NOT EXISTS analysis_stars (
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    org_id      TEXT NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
    created_at  BIGINT NOT NULL,
    PRIMARY KEY (user_id, analysis_id)
);

CREATE INDEX IF NOT EXISTS analysis_stars_user_org ON analysis_stars (user_id, org_id);
CREATE INDEX IF NOT EXISTS analysis_stars_analysis ON analysis_stars (analysis_id);
