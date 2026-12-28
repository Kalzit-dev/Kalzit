-- Jira data sources of earlier versions keep answers for 60 seconds, as new ones do (owner decision
-- 2026-12-28; docs/quality/performance/sources-and-timeouts.md, PERF-C1). The form of earlier
-- versions wrote its default, "off", into every source, so an "off" that somebody chose looks the
-- same: it is switched on as well. Sources in the trash included, so a restored one behaves alike.
--
-- Not touched:
-- - a source whose cache is on, with the time it has;
-- - a source without `cacheEnabled`: it follows its kind's default, on for Jira since this version;
-- - a source managed by provisioning files (unlocked ones included): the file decides, and a
--   changed setting here would be reported as drift;
-- - `updated_at`: nobody edited the source.
--
-- `settings` is JSON as the server writes it: no spaces, every key known to the form, no nested
-- objects, `cacheTtlSecs` a whole number of at most five digits. A quote inside a value is escaped,
-- so the patterns below match keys only. SQLite and PostgreSQL share no JSON function, so plain
-- text functions do it: `#` marks the time of each source switched on here, then its digits go one
-- after another, then 60 takes the place of the mark.
UPDATE datasources SET settings = REPLACE(REPLACE(settings,
        '"cacheEnabled":false', '"cacheEnabled":true'),
        '"cacheTtlSecs":', '"cacheTtlSecs":#')
WHERE kind = 'jira' AND settings LIKE '%"cacheEnabled":false%'
  AND id NOT IN (SELECT resource_id FROM provisioned_resources WHERE kind = 'datasource');

-- Each of these takes at least the first digit left, so five are enough for 86,400.
UPDATE datasources SET settings =
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(settings,
        '"cacheTtlSecs":#0', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#1', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#2', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#3', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#4', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#5', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#6', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#7', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#8', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#9', '"cacheTtlSecs":#')
WHERE kind = 'jira' AND settings LIKE '%"cacheTtlSecs":#%';
UPDATE datasources SET settings =
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(settings,
        '"cacheTtlSecs":#0', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#1', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#2', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#3', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#4', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#5', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#6', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#7', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#8', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#9', '"cacheTtlSecs":#')
WHERE kind = 'jira' AND settings LIKE '%"cacheTtlSecs":#%';
UPDATE datasources SET settings =
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(settings,
        '"cacheTtlSecs":#0', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#1', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#2', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#3', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#4', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#5', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#6', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#7', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#8', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#9', '"cacheTtlSecs":#')
WHERE kind = 'jira' AND settings LIKE '%"cacheTtlSecs":#%';
UPDATE datasources SET settings =
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(settings,
        '"cacheTtlSecs":#0', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#1', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#2', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#3', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#4', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#5', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#6', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#7', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#8', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#9', '"cacheTtlSecs":#')
WHERE kind = 'jira' AND settings LIKE '%"cacheTtlSecs":#%';
UPDATE datasources SET settings =
    REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(settings,
        '"cacheTtlSecs":#0', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#1', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#2', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#3', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#4', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#5', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#6', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#7', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#8', '"cacheTtlSecs":#'),
        '"cacheTtlSecs":#9', '"cacheTtlSecs":#')
WHERE kind = 'jira' AND settings LIKE '%"cacheTtlSecs":#%';

UPDATE datasources SET settings = REPLACE(settings, '"cacheTtlSecs":#', '"cacheTtlSecs":60')
WHERE kind = 'jira' AND settings LIKE '%"cacheTtlSecs":#%';
