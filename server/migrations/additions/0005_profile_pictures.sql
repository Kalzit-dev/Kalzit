-- After migration 0073.
--
-- Profile pictures and what a person says about themselves (docs/api/profiles.md). A picture is
-- kept in three sizes, encoded again by Kalzit; the uploaded file is not. A person may have two:
-- their own, and the one their sign-in service sent. Their own goes first.

CREATE TABLE IF NOT EXISTS profile_pictures (
    user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- 'own' or 'provider'.
    origin        TEXT NOT NULL,
    -- The sign-in service it came from; NULL for an own one.
    provider_id   TEXT REFERENCES sso_providers (id) ON DELETE CASCADE,
    -- Of the three sizes together: it names this picture in its address.
    sha256        TEXT NOT NULL,
    -- Of the file it was made from, so that the same file is not taken twice.
    source_sha256 TEXT NOT NULL,
    -- JPEG, base64: 64, 128 and 256 pixels.
    small         TEXT NOT NULL,
    medium        TEXT NOT NULL,
    large         TEXT NOT NULL,
    updated_at    BIGINT NOT NULL,
    PRIMARY KEY (user_id, origin)
);

-- For the delete above.
CREATE INDEX IF NOT EXISTS profile_pictures_by_provider ON profile_pictures (provider_id);

CREATE TABLE IF NOT EXISTS profile_details (
    user_id            TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    -- The person's task in their own words, at most 80 characters; empty for none.
    job                TEXT NOT NULL DEFAULT '',
    -- When an administrator removed the picture; NULL once the person uploaded another one.
    picture_removed_at BIGINT,
    -- `source_sha256` of the sign-in service's picture that was removed: it does not come back
    -- until the service has another one.
    refused_source     TEXT,
    -- 1 when the person does not want others to see which dashboard they have open.
    presence_hidden    BIGINT NOT NULL DEFAULT 0,
    updated_at         BIGINT NOT NULL
);
