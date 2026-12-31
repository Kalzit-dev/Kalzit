-- After migration 0073.
--
-- The freely designed sign-in page (docs/api/sign-in-page.md). Its choices are server settings
-- (`signin.*`); only what does not fit there has tables: the picture and the text pages.
--
-- A release that does not know these tables leaves them as they are and shows the sign-in page
-- without them.

-- The background picture ('current') and the one before it ('previous', for undo). It is small
-- (at most 2 MB) and public, like the logo (`branding_logo`).
CREATE TABLE IF NOT EXISTS sign_in_pictures (
    id           TEXT PRIMARY KEY,
    content_type TEXT NOT NULL,
    -- base64, without the camera's data (`sign_in_page::picture`).
    data         TEXT NOT NULL,
    sha256       TEXT NOT NULL,
    width        BIGINT NOT NULL,
    height       BIGINT NOT NULL,
    bytes        BIGINT NOT NULL,
    -- Shown to server admins only.
    file_name    TEXT NOT NULL,
    updated_by   TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_at   BIGINT NOT NULL
);

-- Text pages anyone may read (imprint, privacy): at most five.
CREATE TABLE IF NOT EXISTS sign_in_pages (
    slug       TEXT PRIMARY KEY,
    -- JSON: the title and the text per language (`sign_in_page::pages`).
    doc        TEXT NOT NULL,
    -- Counts every save.
    version    BIGINT NOT NULL,
    updated_by TEXT REFERENCES users (id) ON DELETE SET NULL,
    updated_at BIGINT NOT NULL
);

-- For the deletes above.
CREATE INDEX IF NOT EXISTS sign_in_pictures_by_editor ON sign_in_pictures (updated_by);
CREATE INDEX IF NOT EXISTS sign_in_pages_by_editor ON sign_in_pages (updated_by);
