//! A whole database there and back, compared value by value: `kalzit db copy` into PostgreSQL
//! (`KALZIT_TEST_POSTGRES_URL`) and a backup restored into a new installation. The database has
//! rows in every table (the newest state of `upgrades/states`) and on top large and odd ones.
//! Then what goes wrong: a copy that breaks off, a cut or changed backup, another secrets key.
//! A backup of an old release goes into this version.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use kalzit::app::AppState;
use kalzit::backups::{archive, restore::restore};
use kalzit::clock::ManualClock;
use kalzit::config::{Config, sqlite_url};
use kalzit::db_copy::copy_file;
use kalzit::secrets::{Keyring, SecretKey};
use serde_json::json;
use sqlx::Connection;

mod common;
#[path = "support/db_rows.rs"]
mod db_rows;
#[path = "support/old_state.rs"]
mod old_state;

use db_rows::{Cell, Db, Row, Tables, differences, primary_keys};
use old_state::{KEY, data_dir, load, stored};

const AUDIT_ROWS: i64 = 50_000;
const HISTORY_ROWS: i64 = 20_000;
const FOLDER_DEPTH: i64 = 300;
/// The length of the longest text, in characters.
const LONG_TEXT: usize = 8 * 1024 * 1024;

/// Texts that break careless copies: quotes, line ends, separators, characters outside the first
/// plane, combining and right-to-left ones, noncharacters, and what looks like other values.
const ODD_TEXTS: &[&str] = &[
    "",
    " ",
    "NULL",
    "\\N",
    "0",
    "'; DROP TABLE users; --",
    "\"quoted\" 'single' `back` $1 ? %s {}",
    "a\\b\\\\c\\x00",
    "line 1\nline 2\r\nline 3\ttab",
    "\u{1}\u{8}\u{b}\u{1f}\u{7f}\u{85}",
    "Grüße, ẞ ß, ﬁ",
    "e\u{301} is not é",
    "日本語 ภาษาไทย हिन्दी",
    "\u{202e}עברית العربية\u{202c}",
    "\u{1f469}\u{200d}\u{1f52c}\u{1f3f3}\u{fe0f}",
    "\u{feff}bom \u{2028} \u{2029} \u{fffd} \u{ffff} \u{10ffff}",
];

fn keyring(raw: &[u8; 32]) -> Keyring {
    Keyring::from_key(SecretKey::from_bytes(raw).unwrap())
}

fn row<const N: usize>(cells: [(&str, Cell); N]) -> Row {
    cells.into_iter().map(|(column, cell)| (column.to_string(), cell)).collect()
}

fn text(value: impl Into<String>) -> Cell {
    Cell::Text(value.into())
}

/// This version's database at `file` with the newest state and the large and odd rows.
async fn full_database(file: &Path) {
    let url = sqlite_url(file);
    load(stored().last().unwrap()).write(&url).await;
    kalzit::db::connect(&url, 1).await.unwrap().close().await;

    let mut db = Db::open(&url).await;
    let state = db.tables().await;
    let org = state["orgs"][0]["id"].clone();
    db.execute("PRAGMA foreign_keys = ON; BEGIN").await;
    // Many rows, no two alike.
    db.execute(&format!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {AUDIT_ROWS}) \
         INSERT INTO audit_events (id, org_id, actor_user_id, actor_address, action, resource_type, resource_id, \
         summary, created_at) SELECT printf('many-%08d', i), NULL, NULL, CASE i % 3 WHEN 0 THEN NULL ELSE '192.0.2.1' END, \
         'many.rows', NULL, NULL, '{{\"n\":' || i || ',\"text\":\"Zeile ü ' || (i * 7919) || '\"}}', 1700000000000 + i FROM n"
    ))
    .await;
    // Numbers of every size and precision.
    let Cell::Text(org_id) = &org else { panic!("the organization's id") };
    db.execute(&format!(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {HISTORY_ROWS}) \
         INSERT INTO alert_history (id, org_id, rule_id, rule_name, fingerprint, labels, kind, value, at) \
         SELECT printf('many-%08d', i), '{org_id}', 'gone', 'Regel', 'f' || i, '{{}}', 'transition', \
         CASE i % 4 WHEN 0 THEN NULL WHEN 1 THEN i / 3.0 WHEN 2 THEN i ELSE 1.0 / (i * 1e200) END, i FROM n"
    ))
    .await;
    let history = |id: String, value: Cell, at: i64| {
        row([
            ("id", text(id)),
            ("org_id", org.clone()),
            ("rule_id", text("gone")),
            ("rule_name", text("Zahlen")),
            ("fingerprint", text("f")),
            ("labels", text("{}")),
            ("kind", text("transition")),
            ("value", value),
            ("at", Cell::Int(at)),
        ])
    };
    let numbers = [0.1 + 0.2, f64::MAX, f64::MIN, f64::MIN_POSITIVE, 5e-324, 9_007_199_254_740_993.0, f64::INFINITY];
    for (i, number) in numbers.into_iter().enumerate() {
        db.insert("alert_history", &history(format!("real-{i}"), Cell::Real(number), 0)).await;
    }
    for (i, at) in [i64::MIN, i64::MIN + 1, -1, 0, (1 << 53) + 1, i64::MAX].into_iter().enumerate() {
        db.insert("alert_history", &history(format!("int-{i}"), Cell::Null, at)).await;
    }
    // Odd texts, a very long one, and every byte in a binary column.
    let bytes: Vec<u8> = (0..=u8::MAX).collect();
    let long: String = ODD_TEXTS.concat().chars().cycle().take(LONG_TEXT).collect();
    let all: String = ODD_TEXTS.concat();
    for (i, odd) in ODD_TEXTS.iter().copied().chain([all.as_str(), long.as_str()]).enumerate() {
        let id = format!("odd-{i}");
        let dashboard = row([
            ("id", text(&id)),
            ("org_id", org.clone()),
            ("title", text(odd.chars().take(200).collect::<String>())),
            ("search_title", text("")),
            ("version", Cell::Int(1)),
            ("created_at", Cell::Int(0)),
            ("updated_at", Cell::Int(0)),
            ("tags", text("[]")),
            ("sort_title", Cell::Bytes(bytes.iter().copied().cycle().skip(i).take(i * 20).collect())),
        ]);
        db.insert("dashboards", &dashboard).await;
        let version = row([
            ("dashboard_id", text(&id)),
            ("version", Cell::Int(1)),
            ("model", text(odd)),
            ("message", text(odd.chars().rev().take(1000).collect::<String>())),
            ("author_id", Cell::Null),
            ("created_at", Cell::Int(0)),
        ]);
        db.insert("dashboard_versions", &version).await;
    }
    // A deep folder tree whose children were stored before their parents.
    let folder = |i: i64| format!("deep-{i:04}");
    for i in 0..FOLDER_DEPTH {
        let cells = row([
            ("id", text(folder(FOLDER_DEPTH - i))),
            ("org_id", org.clone()),
            ("parent_id", Cell::Null),
            ("name", text(folder(i))),
            ("restricted", Cell::Int(0)),
            ("version", Cell::Int(1)),
            ("created_at", Cell::Int(0)),
            ("updated_at", Cell::Int(0)),
        ]);
        db.insert("folders", &cells).await;
    }
    for i in 2..=FOLDER_DEPTH {
        let (child, parent) = (folder(i), folder(i - 1));
        db.execute(&format!("UPDATE folders SET parent_id = '{parent}' WHERE id = '{child}'")).await;
    }
    db.execute("COMMIT").await;
    db.close().await;
}

async fn read(url: &str) -> Tables {
    let mut db = Db::open(url).await;
    let tables = db.tables().await;
    db.close().await;
    tables
}

async fn keys_of(file: &Path) -> BTreeMap<String, Vec<String>> {
    let mut conn = sqlx::SqliteConnection::connect(&sqlite_url(file)).await.unwrap();
    let keys = primary_keys(&mut conn).await;
    conn.close().await.unwrap();
    keys
}

/// `after` holds exactly the rows and values of `before`.
fn assert_same(before: &Tables, after: &Tables, keys: &BTreeMap<String, Vec<String>>) {
    let found = differences(before, after, keys, &BTreeSet::new());
    let shown = &found[..found.len().min(20)];
    assert!(found.is_empty(), "{} values differ, among them:\n{}", found.len(), shown.join("\n"));
    let rows: usize = before.values().map(Vec::len).sum();
    assert!(rows as i64 > AUDIT_ROWS + HISTORY_ROWS, "only {rows} rows were compared");
}

async fn tables_in(url: &str) -> i64 {
    let Db::Postgres(mut conn) = Db::open(url).await else { panic!("not PostgreSQL") };
    let count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = current_schema()")
            .fetch_one(&mut conn)
            .await
            .unwrap();
    conn.close().await.unwrap();
    count
}

/// Every value arrives, and the server opens the copy without changing any.
#[tokio::test]
async fn a_copy_into_postgres_keeps_every_value() {
    let Some(base) = common::postgres_url("the copy of a large database") else { return };
    let dir = common::private_tempdir();
    let file = dir.path().join("kalzit.db");
    full_database(&file).await;
    let before = read(&sqlite_url(&file)).await;
    let keys = keys_of(&file).await;

    let target = common::postgres_schema(&base).await;
    let started = std::time::Instant::now();
    let summary = copy_file(&file, &target.url, || Ok(keyring(&KEY))).await.unwrap();
    println!("copied {} rows in {:?}", summary.tables.iter().map(|(_, n)| n).sum::<i64>(), started.elapsed());
    assert_same(&before, &read(&target.url).await, &keys);
    assert_same(&before, &read(&sqlite_url(&file)).await, &keys);
    kalzit::db::connect(&target.url, 2).await.unwrap().close().await;
    assert_same(&before, &read(&target.url).await, &keys);
    target.drop_now().await;
    common::remove_dir(dir);
}

/// A copy that breaks off leaves the target empty and the source as it was, so it can simply run
/// again: once because the connection ends in the middle, once because a late table holds an id
/// PostgreSQL cannot store.
#[tokio::test]
async fn a_copy_that_breaks_off_can_run_again() {
    let Some(base) = common::postgres_url("the interrupted copy") else { return };
    let dir = common::private_tempdir();
    let file = dir.path().join("kalzit.db");
    full_database(&file).await;
    let before = read(&sqlite_url(&file)).await;
    let keys = keys_of(&file).await;
    let target = common::postgres_schema(&base).await;

    // The audit log is one of the first tables and by far the longest.
    let name = format!("copy-{}", uuid::Uuid::now_v7().simple());
    let named = format!("{}&application_name={name}", target.url);
    let Db::Postgres(mut admin) = Db::open(&base).await else { panic!("not PostgreSQL") };
    let ended = std::cell::Cell::new(false);
    let copy = async {
        let result = copy_file(&file, &named, || Ok(keyring(&KEY))).await;
        ended.set(true);
        result
    };
    let interrupt = async {
        let started = std::time::Instant::now();
        loop {
            let stopped: Option<bool> = sqlx::query_scalar(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity \
                 WHERE application_name = $1 AND query LIKE 'INSERT INTO \"audit_events\"%'",
            )
            .bind(&name)
            .fetch_optional(&mut admin)
            .await
            .unwrap();
            if stopped == Some(true) {
                break;
            }
            assert!(!ended.get(), "the copy ended before it was interrupted in the audit log");
            assert!(started.elapsed() < common::HANG_GUARD, "the copy never reached the audit log");
            tokio::time::sleep(std::time::Duration::from_millis(2)).await;
        }
    };
    let (copied, ()) = tokio::join!(copy, interrupt);
    let error = copied.unwrap_err();
    println!("interrupted: {error:#}");
    assert_eq!(tables_in(&target.url).await, 0, "the interrupted copy left tables behind");

    // PostgreSQL takes no NUL character in a text. In what names a row it stops the copy: left out,
    // two rows could become one.
    let mut db = Db::open(&sqlite_url(&file)).await;
    db.execute("UPDATE explore_history SET id = id || char(0)").await;
    let error = copy_file(&file, &target.url, || Ok(keyring(&KEY))).await.unwrap_err();
    let error = format!("{error:#}");
    // The message names the row by its key, with the character visible.
    for part in ["explore_history", "column id of the row with id = \"", "\\0\" holds a NUL character"] {
        assert!(error.contains(part), "{part} is not in: {error}");
    }
    assert_eq!(tables_in(&target.url).await, 0, "the failed copy left tables behind");
    db.execute("UPDATE explore_history SET id = substr(id, 1, 36)").await;
    db.close().await;

    assert_same(&before, &read(&sqlite_url(&file)).await, &keys);
    copy_file(&file, &target.url, || Ok(keyring(&KEY))).await.unwrap();
    assert_same(&before, &read(&target.url).await, &keys);
    admin.close().await.unwrap();
    target.drop_now().await;
    common::remove_dir(dir);
}

/// Searches of the Explore history written before 0.9.0 may hold NUL characters.
#[tokio::test]
async fn a_copy_leaves_nul_characters_out_of_texts_and_says_so() {
    let Some(base) = common::postgres_url("the copy of NUL characters") else { return };
    let dir = common::private_tempdir();
    let file = dir.path().join("kalzit.db");
    load(stored().last().unwrap()).write(&sqlite_url(&file)).await;
    kalzit::db::connect(&sqlite_url(&file), 1).await.unwrap().close().await;
    let before = read(&sqlite_url(&file)).await;
    let keys = keys_of(&file).await;
    let texts = before["explore_history"].len();
    assert!(texts > 0);
    let mut db = Db::open(&sqlite_url(&file)).await;
    db.execute("UPDATE explore_history SET search_text = char(0) || search_text || char(0, 0)").await;
    db.close().await;

    let target = common::postgres_schema(&base).await;
    let summary = copy_file(&file, &target.url, || Ok(keyring(&KEY))).await.unwrap();
    assert_eq!(summary.without_nul, [("explore_history", "search_text".to_string(), texts as u64)]);
    let line = format!("explore_history: NUL characters left out of {texts} texts in search_text");
    assert!(summary.to_string().contains(&line), "{summary}");
    let found = differences(&before, &read(&target.url).await, &keys, &BTreeSet::new());
    assert!(found.is_empty(), "{}", found.join("\n"));
    target.drop_now().await;
    common::remove_dir(dir);
}

fn config_in(dir: &tempfile::TempDir) -> Config {
    let mut config = Config::default();
    config.paths.data_dir = dir.path().to_path_buf();
    config
}

/// A backup of the full database, made by the server itself into `target`; answers the file and
/// what the database held when the backup began.
async fn backup(target: &Path, encrypt: bool) -> (PathBuf, Tables, BTreeMap<String, Vec<String>>) {
    let dir = data_dir();
    let file = dir.path().join("kalzit.db");
    full_database(&file).await;
    let mut db = Db::open(&sqlite_url(&file)).await;
    let place = json!({ "kind": "local", "path": target.to_string_lossy() });
    for (key, value) in [
        ("backups.target", place),
        ("backups.allowed_dirs", json!([target.to_string_lossy()])),
        ("backups.encrypt", json!(encrypt)),
    ] {
        db.execute(&format!("DELETE FROM server_settings WHERE key = '{key}'")).await;
        let cells = row([
            ("key", text(key)),
            ("value", text(value.to_string())),
            ("version", Cell::Int(1)),
            ("updated_at", Cell::Int(0)),
        ]);
        db.insert("server_settings", &cells).await;
    }
    // The run cleans up the runs of long ago; its own is in the backup as running.
    db.execute("DELETE FROM backup_runs").await;
    db.close().await;

    let config = config_in(&dir);
    let pool = kalzit::db::connect(&config.database_url(), 4).await.unwrap();
    let clock = Arc::new(ManualClock::new(1_800_000_000_000));
    let state = AppState::new(config, pool, clock, None).await.unwrap();
    let before = read(&sqlite_url(&file)).await;
    let keys = keys_of(&file).await;
    let started = std::time::Instant::now();
    let run = kalzit::backups::run(&state, "manual", None, None).await.unwrap();
    let run = serde_json::to_value(&run).unwrap();
    assert_eq!(run["status"], "succeeded", "{run}");
    println!("backup of {} bytes in {:?}", run["sizeBytes"], started.elapsed());
    let made = target.join(run["fileName"].as_str().unwrap());
    common::Finish::new(state, Arc::new(dir)).finish().await;
    (made, before, keys)
}

/// What a restore put back is what the server held, and the server opens it.
async fn assert_restored(config: &Config, before: &Tables, keys: &BTreeMap<String, Vec<String>>) {
    let mut after = read(&config.database_url()).await;
    let runs = after.insert("backup_runs".into(), Vec::new()).unwrap();
    assert_eq!(runs.len(), 1, "only the backup's own run: {runs:?}");
    assert_same(before, &after, keys);
    kalzit::db::connect(&config.database_url(), 1).await.unwrap().close().await;
}

#[tokio::test]
async fn a_backup_restores_every_value_and_only_with_its_key() {
    let outside = common::private_tempdir();
    let (file, before, keys) = backup(outside.path(), true).await;
    let here = data_dir();
    let config = config_in(&here);
    let started = std::time::Instant::now();
    assert!(restore(&config, &file, 1).await.unwrap().database);
    println!("restored in {:?}", started.elapsed());
    assert_restored(&config, &before, &keys).await;

    // From here on nothing may change what is there: not another key, not a broken file.
    let mut db = Db::open(&config.database_url()).await;
    db.execute("DELETE FROM backup_runs").await;
    db.close().await;
    let whole = std::fs::read(&file).unwrap();
    let mut changed = whole.clone();
    changed[whole.len() / 2] ^= 1;
    let cut = |length: usize| whole[..length].to_vec();
    let broken = [
        ("half", cut(whole.len() / 2)),
        ("without the last byte", cut(whole.len() - 1)),
        ("only the start", cut(40)),
        ("one bit changed", changed),
    ];
    for (i, (what, bytes)) in broken.into_iter().enumerate() {
        let bad = outside.path().join("broken.zip.enc");
        std::fs::write(&bad, bytes).unwrap();
        let error = restore(&config, &bad, 10 + i as i64).await.err().unwrap_or_else(|| panic!("{what}: restored"));
        println!("{what}: {error:#}");
    }
    let work = here.path().join("backup-work");
    assert!(!work.exists() || std::fs::read_dir(&work).unwrap().next().is_none(), "work files stayed behind");
    assert_same(&before, &read(&config.database_url()).await, &keys);

    // A server with another key refuses the backup and says which key it takes.
    let other = data_dir();
    std::fs::write(other.path().join(kalzit::secrets::KEY_FILE), data_encoding::BASE64.encode(&[8; 32])).unwrap();
    let config = config_in(&other);
    let error = restore(&config, &file, 1).await.err().expect("restored with another key");
    assert!(format!("{error:#}").contains("use the key the backup was taken with"), "{error:#}");
    assert!(!other.path().join("kalzit.db").exists(), "the refused restore left a database");
    for dir in [outside, here, other] {
        common::remove_dir(dir);
    }
}

#[tokio::test]
async fn an_unencrypted_backup_restores_every_value_and_never_a_cut_one() {
    let outside = common::private_tempdir();
    let (file, before, keys) = backup(outside.path(), false).await;
    let here = data_dir();
    let config = config_in(&here);
    let whole = std::fs::read(&file).unwrap();
    let mut changed = whole.clone();
    changed[whole.len() / 2] ^= 1;
    for (i, bytes) in [whole[..whole.len() / 2].to_vec(), changed].into_iter().enumerate() {
        let bad = outside.path().join("broken.zip");
        std::fs::write(&bad, bytes).unwrap();
        assert!(restore(&config, &bad, 10 + i as i64).await.is_err(), "a broken backup was restored");
        assert!(!here.path().join("kalzit.db").exists(), "the refused restore left a database");
    }
    assert!(restore(&config, &file, 1).await.unwrap().database);
    assert_restored(&config, &before, &keys).await;
    for dir in [outside, here] {
        common::remove_dir(dir);
    }
}

/// The backup of an old release goes into this version, which upgrades it at its start.
#[tokio::test]
async fn a_backup_of_an_old_release_restores_into_this_version() {
    for version in stored() {
        let old = common::private_tempdir();
        let file = old.path().join("kalzit.db");
        let mut state = load(&version);
        state.write(&sqlite_url(&file)).await;
        let mut plain = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        plain.start_file("kalzit.db", zip::write::SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut plain, &std::fs::read(&file).unwrap()).unwrap();
        let plain = plain.finish().unwrap().into_inner();
        let sealed = old.path().join("backup.zip.enc");
        let mut out = std::fs::File::create(&sealed).unwrap();
        archive::encrypt(&keyring(&KEY), &mut plain.as_slice(), &mut out).unwrap();
        drop(out);

        let here = data_dir();
        let config = config_in(&here);
        // The server has data of its own, which the backup replaces.
        other_database(&config).await;
        assert!(restore(&config, &sealed, 1).await.unwrap().database);
        kalzit::db::connect(&config.database_url(), 1).await.unwrap().close().await;
        let after = read(&config.database_url()).await;
        // What a start writes anew is held to its meaning in upgrades.rs.
        let written = BTreeSet::from([
            "sort_key_state.version",
            "dashboards.sort_title",
            "analyses.sort_title",
            "library_panels.sort_name",
            "playlists.sort_name",
            "service_accounts.sort_name",
            "dashboard_import_reports.file_uid",
            "dashboard_import_reports.file_uid_known",
        ]);
        let keys = keys_of(&here.path().join("kalzit.db")).await;
        assert_eq!(differences(&state.rows, &after, &keys, &written), Vec::<String>::new(), "{version}");
        for dir in [old, here] {
            common::remove_dir(dir);
        }
    }
}

/// A database with one organization that no state has.
async fn other_database(config: &Config) {
    let pool = kalzit::db::connect(&config.database_url(), 1).await.unwrap();
    sqlx::query("INSERT INTO orgs (id, name, created_at) VALUES ('before', 'Vorher', 0)").execute(&pool).await.unwrap();
    pool.close().await;
}

/// When the backup cannot take the database's place, the changes SQLite still had in the WAL stay
/// with the old database: a folder in its place makes the last step fail on every system.
#[test]
fn a_restore_that_fails_keeps_the_wal() {
    let dir = common::private_tempdir();
    let database = dir.path().join("kalzit.db");
    std::fs::create_dir(&database).unwrap();
    std::fs::write(database.join("in-the-way"), "").unwrap();
    let wal = dir.path().join("kalzit.db-wal");
    std::fs::write(&wal, "changes").unwrap();
    let backup = dir.path().join("backup.db");
    std::fs::write(&backup, "backup").unwrap();
    kalzit::updates::install::restore_database(&backup, &database).unwrap_err();
    assert_eq!(std::fs::read_to_string(&wal).expect("the WAL is gone"), "changes");
    let mut left: Vec<String> =
        std::fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    left.sort();
    assert_eq!(left, ["backup.db", "kalzit.db", "kalzit.db-wal"]);

    // In place, nothing of the old database is left to replay.
    std::fs::remove_dir_all(&database).unwrap();
    std::fs::write(&database, "old").unwrap();
    kalzit::updates::install::restore_database(&backup, &database).unwrap();
    assert_eq!(std::fs::read_to_string(&database).unwrap(), "backup");
    assert!(!wal.exists());
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    common::remove_dir(dir);
}
