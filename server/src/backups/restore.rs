//! `kalzit backup restore <file>`: puts a backup back on a stopped server (docs/guide/backup.md,
//! "Restore from a Kalzit backup"). The only way a backup is restored; the API never does it.
//!
//! The server must be stopped (the data directory's lock is held exclusively throughout). An
//! encrypted backup is opened with the secrets key the server loads. The zip's entries are
//! checked before anything is written: only `kalzit.db`, `acme/...`, `plugins/...`, `kalzit.toml`
//! and `README.txt`, plain relative paths. Then `kalzit.db` replaces the SQLite database (its WAL
//! files go first), `acme/` and `plugins/` replace those folders (the old ones are kept next to
//! them as `<name>.before-restore-<time>`), and `kalzit.toml` is written next to the data as
//! `kalzit.toml.restored` for the operator to compare: the configuration in force is never
//! overwritten.
//!
//! A plain SQLite file, as an update and the Updates page keep them in `updates/backups`, replaces
//! only the database.
//!
//! Before anything is replaced, SQLite checks the database of either backup, and its schema and the
//! keys of its secrets are checked as well. The replaced database is kept as
//! `kalzit.db.before-restore-<time>`, a file this command takes too.

use std::io::{self, Read};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};
use sqlx::sqlite::{SqliteConnectOptions, SqliteConnection};
use sqlx::{ConnectOptions, Connection};

use crate::config::Config;
use crate::secrets::Keyring;

/// What a restore did, for the command's output.
pub struct Restored {
    pub database: bool,
    /// The database that was replaced, and what else belongs to it.
    pub kept_database: Vec<PathBuf>,
    pub folders: Vec<String>,
    pub config_copy: Option<PathBuf>,
    pub kept: Vec<PathBuf>,
    /// Which account can open the restored plugins, and a warning when one cannot (Windows).
    pub access: Vec<String>,
}

impl std::fmt::Display for Restored {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        if self.database {
            writeln!(f, "restored the database")?;
        } else {
            writeln!(f, "the backup holds no database (PostgreSQL: restore it with pg_restore)")?;
        }
        for (i, kept) in self.kept_database.iter().enumerate() {
            let unread = kept.to_string_lossy().ends_with(crate::updates::install::UNREAD_WAL);
            let what = match i {
                0 => "the replaced database",
                _ if unread => "changes of it that SQLite cannot read",
                _ => "its latest changes",
            };
            // The database URL has `/` on Windows too: shown with one kind of separator.
            let kept: PathBuf = kept.components().collect();
            writeln!(f, "kept {what} as {}", kept.display())?;
        }
        for folder in &self.folders {
            writeln!(f, "restored {folder}/")?;
        }
        for kept in &self.kept {
            writeln!(f, "kept the previous folder as {}", kept.display())?;
        }
        if let Some(copy) = &self.config_copy {
            writeln!(f, "wrote the backup's configuration to {}; compare it with yours", copy.display())?;
        }
        for line in &self.access {
            writeln!(f, "{line}")?;
        }
        write!(f, "start Kalzit again")
    }
}

/// Whether `name` is an entry a backup may hold.
fn allowed_entry(name: &str) -> bool {
    let plain = !name.is_empty()
        && !name.starts_with('/')
        && !name.contains('\\')
        && !name.contains(':')
        && name.split('/').all(|part| !part.is_empty() && part != "." && part != "..");
    plain
        && (matches!(name, "kalzit.db" | "kalzit.toml" | "README.txt")
            || name.starts_with("acme/")
            || name.starts_with("plugins/"))
}

/// Opens `file` as a zip: decrypted into `work` first when it is encrypted.
fn open_zip(file: &Path, work: &Path, keyring: Option<&Keyring>) -> Result<zip::ZipArchive<std::fs::File>> {
    let mut head = [0u8; 10];
    let read = std::fs::File::open(file)
        .with_context(|| format!("opening {}", file.display()))?
        .read(&mut head)
        .context("reading the backup")?;
    let path = if super::archive::is_encrypted(&head[..read]) {
        let Some(keyring) = keyring else {
            let hint = crate::secrets::package_key_hint().map(|hint| format!("; {hint}")).unwrap_or_default();
            bail!("the backup is encrypted, and no secrets key is loaded{hint}")
        };
        let plain = work.join("backup.zip");
        let mut input = io::BufReader::new(std::fs::File::open(file)?);
        let mut output = io::BufWriter::new(std::fs::File::create(&plain)?);
        super::archive::decrypt(keyring, &mut input, &mut output).context("decrypting the backup")?;
        io::Write::flush(&mut output)?;
        plain
    } else {
        file.to_path_buf()
    };
    zip::ZipArchive::new(std::fs::File::open(&path)?).context("reading the backup as a zip file")
}

fn extract_to(zip: &mut zip::ZipArchive<std::fs::File>, index: usize, target: &Path) -> Result<()> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut entry = zip.by_index(index)?;
    let mut out = std::fs::File::create(target).with_context(|| format!("writing {}", target.display()))?;
    io::copy(&mut entry, &mut out)?;
    out.sync_all()?;
    Ok(())
}

/// `restore_file` without a database whose secrets no loaded key reads.
pub async fn restore(config: &Config, file: &Path, now_ms: i64) -> Result<Restored> {
    restore_file(config, file, now_ms, false).await
}

/// Restores `file` into the data directory of `config`. `now_ms` names what is kept.
/// `unreadable_secrets` also takes a database whose secrets need another key than the loaded one.
pub async fn restore_file(config: &Config, file: &Path, now_ms: i64, unreadable_secrets: bool) -> Result<Restored> {
    let data_dir = &config.paths.data_dir;
    let _lock = crate::secrets::hold_exclusive(data_dir)?;
    // A server takes this one before it opens the database, so none starts in the middle.
    let _database = crate::db::InstanceLock::acquire(&config.database_url(), data_dir)?;
    // The next start could put the backup of the update over what is restored here.
    crate::updates::boot::refuse_unfinished(data_dir)?;
    let keys = Keyring::load(data_dir);
    if is_sqlite(file)? {
        return restore_plain(config, file, now_ms, &keys, unreadable_secrets).await;
    }
    let work = data_dir.join("backup-work").join(format!("restore-{now_ms}"));
    std::fs::create_dir_all(&work).context("making the work folder")?;
    let result = restore_in(config, file, now_ms, &work, &keys, unreadable_secrets).await;
    let _ = std::fs::remove_dir_all(&work);
    result
}

fn is_sqlite(file: &Path) -> Result<bool> {
    const HEAD: &[u8] = b"SQLite format 3\0";
    let mut head = Vec::new();
    let input = std::fs::File::open(file).with_context(|| format!("opening {}", file.display()))?;
    input.take(HEAD.len() as u64).read_to_end(&mut head).context("reading the backup")?;
    Ok(head == HEAD)
}

async fn restore_plain(
    config: &Config,
    file: &Path,
    now_ms: i64,
    keys: &Result<Keyring>,
    unreadable_secrets: bool,
) -> Result<Restored> {
    let Some(db) = crate::db::sqlite_file(&config.database_url()) else {
        bail!("the backup is a SQLite database, but this server is configured for PostgreSQL");
    };
    let mut wal = file.as_os_str().to_os_string();
    wal.push("-wal");
    if std::fs::metadata(&wal).is_ok_and(|m| m.len() > 0) {
        bail!(
            "{} is a database in use, not a backup: its latest changes are in {}",
            file.display(),
            Path::new(&wal).display()
        );
    }
    check_database(file, file, keys, unreadable_secrets).await?;
    let kept_database = keep_database(&db, now_ms).await?;
    if let Err(e) = crate::updates::install::restore_database(file, &db) {
        drop_kept(&kept_database);
        return Err(anyhow::Error::new(e).context("restoring the database"));
    }
    Ok(Restored {
        database: true,
        kept_database,
        folders: Vec::new(),
        config_copy: None,
        kept: Vec::new(),
        access: Vec::new(),
    })
}

/// Refuses a database that is damaged, not Kalzit's or from a newer version, and one whose secrets
/// the loaded key does not read: `unreadable_secrets` takes that one too, but only with some key
/// loaded, for the next start needs one. `backup` is the file the messages name: `database` itself or
/// the backup it was unpacked from.
async fn check_database(
    database: &Path,
    backup: &Path,
    keys: &Result<Keyring>,
    unreadable_secrets: bool,
) -> Result<()> {
    let found = inspect(database)
        .await
        .with_context(|| format!("{} is damaged or not complete; nothing was changed", backup.display()))?;
    let Some(found) = found else {
        bail!("{} is not a database of Kalzit; nothing was changed", backup.display());
    };
    let latest = crate::db::latest_migration();
    if found.schema > latest {
        bail!(
            "{} was written by a newer Kalzit (schema {}; this version knows up to {latest}). Install that version \
             first, then restore it; nothing was changed",
            backup.display(),
            found.schema
        );
    }
    let unreadable: Vec<&str> = found
        .secrets
        .iter()
        .filter(|(_, ids)| ids.iter().any(|id| !keys.as_ref().is_ok_and(|ring| ring.knows(id))))
        .map(|(what, _)| *what)
        .collect();
    if unreadable.is_empty() {
        return Ok(());
    }
    if let Err(e) = keys {
        bail!(
            "some passwords and tokens in {} need a secrets key, and none is loaded: {}. Nothing was changed. Set a \
             key first, then run this again: {e:#}",
            backup.display(),
            unreadable.join(", ")
        );
    }
    if !unreadable_secrets {
        bail!(
            "some passwords and tokens in {} need a secrets key that is not loaded: {}. Nothing was changed. Give \
             Kalzit the key the backup was taken with; or run again with --allow-unreadable-secrets, then they do \
             not work until you enter them again",
            backup.display(),
            unreadable.join(", ")
        );
    }
    Ok(())
}

async fn keep_database(database: &Path, now_ms: i64) -> Result<Vec<PathBuf>> {
    let kept = crate::updates::install::keep_database(database, now_ms).await;
    kept.context("keeping the current database; nothing was changed")
}

/// Removes the copies of a database that stayed in its place.
fn drop_kept(kept: &[PathBuf]) {
    for path in kept {
        let _ = std::fs::remove_file(path);
    }
}

/// What a backup's database holds.
struct Found {
    schema: i64,
    /// The keys of its secrets, by what the secrets belong to. Values nobody has to enter again
    /// (`db_copy::Encrypted::spare`) are left out.
    secrets: Vec<(&'static str, Vec<String>)>,
}

/// Reads a backup's database; `None` when it is not one of Kalzit, an error when it is damaged.
async fn inspect(file: &Path) -> Result<Option<Found>> {
    // Immutable: SQLite creates no files next to the backup.
    let options = SqliteConnectOptions::new().filename(file).read_only(true).immutable(true);
    let mut db = options.connect().await?;
    let found = inspect_open(&mut db).await;
    // Closed on every path: Windows cannot move a file that is still open.
    db.close().await.ok();
    found
}

async fn inspect_open(db: &mut SqliteConnection) -> Result<Option<Found>> {
    let (tables,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('_sqlx_migrations', 'orgs', 'users')",
    )
    .fetch_one(&mut *db)
    .await?;
    if tables != 3 {
        return Ok(None);
    }
    let (check,): (String,) = sqlx::query_as("PRAGMA quick_check(1)").fetch_one(&mut *db).await?;
    if check != "ok" {
        bail!("{check}");
    }
    let (schema,): (i64,) = sqlx::query_as("SELECT COALESCE(MAX(version), 0) FROM _sqlx_migrations WHERE success")
        .fetch_one(&mut *db)
        .await?;
    let mut secrets = Vec::new();
    for e in crate::db_copy::ENCRYPTED.iter().filter(|e| e.spare.is_none()) {
        // An older database may not have the table or the column yet.
        let (there,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM pragma_table_info($1) WHERE name = $2")
            .bind(e.table)
            .bind(e.key_id)
            .fetch_one(&mut *db)
            .await?;
        if there > 0 {
            let select = format!("SELECT DISTINCT {key} FROM {} WHERE {key} IS NOT NULL", e.table, key = e.key_id);
            let ids: Vec<(String,)> = sqlx::query_as(sqlx::AssertSqlSafe(select)).fetch_all(&mut *db).await?;
            secrets.push((e.what, ids.into_iter().map(|(id,)| id).collect()));
        }
    }
    let (shared,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM pragma_table_info('acme_shared')").fetch_one(&mut *db).await?;
    if shared > 0 {
        let rows: Vec<(String,)> = sqlx::query_as("SELECT envelope FROM acme_shared").fetch_all(&mut *db).await?;
        let ids = rows.iter().filter_map(|(text,)| crate::acme::store::shared_key_id(text)).collect();
        secrets.push(("the ACME account and certificates", ids));
    }
    Ok(Some(Found { schema, secrets }))
}

async fn restore_in(
    config: &Config,
    file: &Path,
    now_ms: i64,
    work: &Path,
    keys: &Result<Keyring>,
    unreadable_secrets: bool,
) -> Result<Restored> {
    let data_dir = &config.paths.data_dir;
    let mut zip = open_zip(file, work, keys.as_ref().ok())?;
    let mut names = Vec::new();
    for i in 0..zip.len() {
        let entry = zip.by_index(i)?;
        let name = entry.name().map_err(|e| anyhow::anyhow!("reading the backup's entries: {e}"))?.to_string();
        if entry.is_dir() {
            continue;
        }
        if !allowed_entry(&name) || entry.is_symlink() {
            bail!("the backup holds an entry Kalzit does not restore: {name:?}");
        }
        names.push((i, name));
    }
    let has_db = names.iter().any(|(_, n)| n == "kalzit.db");
    let db_file = crate::db::sqlite_file(&config.database_url());
    if has_db && db_file.is_none() {
        bail!("the backup holds a SQLite database, but this server is configured for PostgreSQL");
    }
    let mut restored = Restored {
        database: false,
        kept_database: Vec::new(),
        folders: Vec::new(),
        config_copy: None,
        kept: Vec::new(),
        access: Vec::new(),
    };
    // Everything is unpacked into the work folder first, so a broken entry changes nothing.
    let staged = work.join("staged");
    for (i, name) in &names {
        extract_to(&mut zip, *i, &staged.join(name))?;
    }
    if has_db {
        check_database(&staged.join("kalzit.db"), file, keys, unreadable_secrets).await?;
    }
    // The folders to replace, each with where it goes. The plugin folder is checked before
    // anything is touched, so a refused restore leaves the database and every folder as they are:
    // it must be Kalzit's own (never a general folder `paths.plugins_dir` points at) and its parent
    // writable, for the old one is moved aside there.
    let folders: Vec<(&str, PathBuf)> = ["acme", "plugins"]
        .into_iter()
        .filter(|folder| staged.join(folder).is_dir())
        .map(|folder| {
            let to = if folder == "plugins" { config.plugins_dir() } else { data_dir.join(folder) };
            (folder, to)
        })
        .collect();
    for (folder, to) in &folders {
        if *folder == "plugins" {
            crate::data_dir::check_plugins_dir_own(to).context("restoring the plugins")?;
            check_writable_parent(to, now_ms).context("restoring the plugins")?;
        }
    }
    if let (true, Some(db)) = (has_db, &db_file) {
        restored.kept_database = keep_database(db, now_ms).await?;
    }
    // The old folders go aside first (renames, undone on a failure), then the database, then the
    // folders from the backup: a failure before the database is restored puts everything back.
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    for (folder, to) in &folders {
        if !to.exists() {
            continue;
        }
        let kept = to.with_file_name(format!(
            "{}.before-restore-{now_ms}",
            to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| folder.to_string())
        ));
        if let Err(e) = std::fs::rename(to, &kept) {
            let undone = put_back(&moved);
            drop_kept(&restored.kept_database);
            bail!(
                "moving {} aside failed: {e}. Nothing was restored{undone}; check that Kalzit may rename in {}",
                to.display(),
                to.parent().map(|p| p.display().to_string()).unwrap_or_default()
            );
        }
        moved.push((to.clone(), kept));
    }
    if let (true, Some(db)) = (has_db, db_file) {
        if let Err(e) = crate::updates::install::restore_database(&staged.join("kalzit.db"), &db) {
            let undone = put_back(&moved);
            drop_kept(&restored.kept_database);
            return Err(anyhow::Error::new(e)
                .context(format!("restoring the database; the folders were left as they were{undone}")));
        }
        restored.database = true;
    }
    restored.kept = moved.iter().map(|(_, kept)| kept.clone()).collect();
    for (folder, to) in &folders {
        if let Err(e) = place_folder(&staged.join(folder), to, (*folder == "plugins").then_some(data_dir.as_path())) {
            let before = moved.iter().find(|(from, _)| from == to).map(|(_, kept)| kept);
            let hint = match before {
                Some(kept) => format!("the previous folder is kept as {}", kept.display()),
                None => "there was no previous folder".to_string(),
            };
            let database = match restored.kept_database.first() {
                Some(kept) => {
                    format!("the database is already restored, the previous one kept as {}; ", kept.display())
                }
                None if restored.database => "the database is already restored; ".to_string(),
                None => String::new(),
            };
            return Err(e.context(format!(
                "restoring {folder}/ failed: {database}{hint}. Free the space or fix the rights and run the \
                 restore again"
            )));
        }
        restored.folders.push(folder.to_string());
        #[cfg(windows)]
        if *folder == "plugins" {
            restored.access = crate::data_dir::acl::access_report(to, data_dir);
        }
    }
    let toml = staged.join("kalzit.toml");
    if toml.is_file() {
        let copy = data_dir.join("kalzit.toml.restored");
        std::fs::copy(&toml, &copy).context("writing kalzit.toml.restored")?;
        restored.config_copy = Some(copy);
    }
    Ok(restored)
}

/// Fails unless Kalzit may create and rename entries in the parent of `dir` (the folder that
/// receives `dir` and the one moved aside; its nearest existing folder when it is missing), with
/// a probe file that is removed right away.
fn check_writable_parent(dir: &Path, now_ms: i64) -> Result<()> {
    let Some(mut parent) = dir.parent().filter(|p| !p.as_os_str().is_empty()) else {
        bail!("{} has no parent folder", dir.display());
    };
    while !parent.exists() {
        let Some(up) = parent.parent().filter(|p| !p.as_os_str().is_empty()) else { break };
        parent = up;
    }
    let probe = parent.join(format!(".kalzit-restore-probe-{now_ms}"));
    std::fs::write(&probe, b"").with_context(|| format!("{} is not writable for Kalzit", parent.display()))?;
    let _ = std::fs::remove_file(&probe);
    Ok(())
}

/// Moves the folders set aside back to their places (undo of a restore that stopped before the
/// database); answers a note for the error message when one could not go back.
fn put_back(moved: &[(PathBuf, PathBuf)]) -> String {
    let mut stuck = Vec::new();
    for (to, kept) in moved.iter().rev() {
        if std::fs::rename(kept, to).is_err() {
            stuck.push(format!("{} is still at {}", to.display(), kept.display()));
        }
    }
    if stuck.is_empty() { String::new() } else { format!(" ({}; rename it back by hand)", stuck.join(", ")) }
}

/// The name a folder of the backup has until it is copied completely.
fn half_copied(folder: &Path) -> PathBuf {
    folder.with_file_name(format!("{}.restoring", folder.file_name().unwrap_or_default().to_string_lossy()))
}

/// Copies a folder of the backup to `to`, which is free: first beside it, so `to` is never there in
/// part, wherever a cut comes. With `private`, the data directory, `to` gets private permissions of
/// its own, for the account that directory belongs to.
fn place_folder(from: &Path, to: &Path, private: Option<&Path>) -> Result<()> {
    let half = half_copied(to);
    if half.exists() {
        std::fs::remove_dir_all(&half).with_context(|| format!("removing {}", half.display()))?;
    }
    let copied = if let Some(data_dir) = private {
        // Outside the data directory nothing private is inherited: the folder itself is.
        crate::data_dir::create_private_dir(&half, data_dir).with_context(|| format!("creating {}", half.display()))
    } else {
        Ok(())
    }
    .and_then(|()| copy_dir(from, &half).with_context(|| format!("copying into {}", half.display())))
    .and_then(|()| std::fs::rename(&half, to).with_context(|| format!("renaming {}", half.display())));
    if copied.is_err() {
        let _ = std::fs::remove_dir_all(&half);
    }
    copied
}

/// The folders a restore replaces that are missing because it was cut off before the new one was
/// there: the one from before the restore is beside it, the newest of those is named, or the new one
/// is there in part.
pub fn left_aside(config: &Config) -> Vec<(PathBuf, Option<PathBuf>)> {
    let newest = |folder: &Path| {
        let start = format!("{}.before-restore-", folder.file_name()?.to_string_lossy());
        let beside = std::fs::read_dir(folder.parent()?).ok()?.flatten();
        let time = |path: &Path| path.file_name()?.to_str()?.strip_prefix(&start)?.parse::<i64>().ok();
        beside.map(|e| e.path()).filter(|path| path.is_dir()).filter_map(|path| Some((time(&path)?, path))).max()
    };
    [config.paths.data_dir.join("acme"), config.plugins_dir()]
        .into_iter()
        .filter(|folder| !folder.exists())
        .map(|folder| (newest(&folder).map(|(_, kept)| kept), folder))
        .filter(|(kept, folder)| kept.is_some() || half_copied(folder).exists())
        .map(|(kept, folder)| (folder, kept))
        .collect()
}

/// Copies a folder: new files take the data directory's private permissions, like a restore by
/// hand (docs/guide/backup.md: copy, do not move).
fn copy_dir(from: &Path, to: &Path) -> io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What an interrupted `kalzit update rollback --restore-database` leaves can be restored.
    #[tokio::test]
    async fn a_database_is_checked_before_it_replaces_the_current_one() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::default();
        config.paths.data_dir = dir.path().to_path_buf();
        let url = config.database_url();
        let migration = "SELECT description FROM _sqlx_migrations WHERE version = 1";
        let backup = dir.path().join("kalzit-0.8.9-1.db");
        let db = crate::db::connect(&url, 1).await.unwrap();
        let (before,): (String,) = sqlx::query_as(migration).fetch_one(&db).await.unwrap();
        sqlx::query("VACUUM INTO $1").bind(backup.to_string_lossy().into_owned()).execute(&db).await.unwrap();
        // A change after the backup, to see which database is in place.
        sqlx::query("UPDATE _sqlx_migrations SET description = 'later' WHERE version = 1").execute(&db).await.unwrap();
        db.close().await;
        let database = dir.path().join("kalzit.db");
        let later = std::fs::read(&database).unwrap();
        // A folder a zip replaces as well.
        let acme = dir.path().join("acme");
        std::fs::create_dir(&acme).unwrap();
        std::fs::write(acme.join("mine"), "").unwrap();
        // The same database in a backup of Kalzit's own kind.
        let zipped = |file: &Path| {
            let path = file.with_extension("zip");
            let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
            for (name, bytes) in [("kalzit.db", std::fs::read(file).unwrap()), ("acme/theirs", Vec::new())] {
                zip.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
                io::Write::write_all(&mut zip, &bytes).unwrap();
            }
            zip.finish().unwrap();
            path
        };
        let refused = async |file: &Path, allowed: bool, parts: &[&str]| {
            for file in [file.to_path_buf(), zipped(file)] {
                let Err(e) = restore_file(&config, &file, 1, allowed).await else {
                    panic!("{} went through", file.display())
                };
                let text = e.to_string();
                assert!(parts.iter().all(|part| text.contains(part)), "{}: {e:#}", file.display());
                assert!(acme.join("mine").exists(), "{}", file.display());
            }
        };

        // A database next to its WAL is one in use.
        let wal = dir.path().join("kalzit-0.8.9-1.db-wal");
        std::fs::write(&wal, "changes").unwrap();
        let Err(e) = restore(&config, &backup, 1).await else { panic!("the restore went through") };
        assert!(e.to_string().contains("a database in use"), "{e:#}");
        std::fs::remove_file(&wal).unwrap();

        let other = dir.path().join("other.db");
        let mut db = SqliteConnectOptions::new().filename(&other).create_if_missing(true).connect().await.unwrap();
        sqlx::query("CREATE TABLE notes (text TEXT)").execute(&mut db).await.unwrap();
        db.close().await.unwrap();
        refused(&other, false, &["not a database of Kalzit"]).await;

        // A file that ends too early, one with a damaged page, and one a newer Kalzit wrote.
        let bytes = std::fs::read(&backup).unwrap();
        // A table no other check reads.
        let root = "SELECT rootpage, (SELECT page_size FROM pragma_page_size) FROM sqlite_master WHERE name = 'users'";
        let mut db = SqliteConnectOptions::new().filename(&backup).read_only(true).connect().await.unwrap();
        let (page, page_size): (i64, i64) = sqlx::query_as(root).fetch_one(&mut db).await.unwrap();
        db.close().await.unwrap();
        let mut damaged = bytes.clone();
        let (page, page_size) = (page as usize, page_size as usize);
        damaged[(page - 1) * page_size..page * page_size].fill(0xff);
        for bytes in [&bytes[..bytes.len() / 2], &damaged[..]] {
            let broken = dir.path().join("broken.db");
            std::fs::write(&broken, bytes).unwrap();
            refused(&broken, false, &["damaged or not complete"]).await;
        }
        let change = async |name: &str, sql: &'static str| {
            let file = dir.path().join(name);
            std::fs::write(&file, &bytes).unwrap();
            let mut db = SqliteConnectOptions::new().filename(&file).connect().await.unwrap();
            sqlx::query(sql).execute(&mut db).await.unwrap();
            db.close().await.unwrap();
            file
        };
        let newer = change("newer.db", "UPDATE _sqlx_migrations SET version = 9999 WHERE version = 1").await;
        refused(&newer, false, &["a newer Kalzit (schema 9999"]).await;

        // Secrets need a key, for the next start asks for one; under another key an extra word.
        let secret = "INSERT INTO server_secrets (owner, field, key_id, nonce, ciphertext) \
                      VALUES ('o', 'f', 'k', '', '')";
        let locked = change("locked.db", secret).await;
        for allowed in [false, true] {
            refused(&locked, allowed, &["server settings", "none is loaded", "Set a key first"]).await;
        }
        let key = dir.path().join(crate::secrets::KEY_FILE);
        std::fs::write(&key, data_encoding::BASE64.encode(&[7; 32])).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&key, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        refused(&locked, false, &["server settings", "--allow-unreadable-secrets"]).await;

        // An update that is not finished could still put its own backup in place.
        let plan = crate::updates::install::Layout::new(dir.path()).plan_file();
        std::fs::create_dir_all(plan.parent().unwrap()).unwrap();
        std::fs::write(&plan, "{").unwrap();
        refused(&backup, false, &["plan.json", "to another folder"]).await;
        std::fs::remove_file(&plan).unwrap();

        let kept = |now_ms: i64| dir.path().join(format!("kalzit.db.before-restore-{now_ms}"));
        assert!(!kept(1).exists(), "a refused restore copies nothing");
        assert_eq!(std::fs::read(&database).unwrap(), later);

        for (now_ms, file, folders) in [(1, backup.clone(), 0), (2, zipped(&backup), 1)] {
            std::fs::write(&database, &later).unwrap();
            let kept = kept(now_ms);
            let done = restore(&config, &file, now_ms).await.unwrap();
            assert!(done.database && done.folders.len() == folders, "{done}");
            assert_eq!(done.kept_database, std::slice::from_ref(&kept));
            assert!(done.to_string().contains(&format!("kept the replaced database as {}", kept.display())), "{done}");
            assert_eq!(std::fs::read(&kept).unwrap(), later);
            let db = crate::db::connect(&url, 1).await.unwrap();
            let (now,): (String,) = sqlx::query_as(migration).fetch_one(&db).await.unwrap();
            assert_eq!(now, before);
            db.close().await;
        }
        assert!(restore_file(&config, &zipped(&locked), 3, true).await.unwrap().database);
        // The way back: what was kept is a backup like any other.
        assert!(restore(&config, &kept(1), 4).await.unwrap().database);
        assert_eq!(std::fs::read(&database).unwrap(), later);

        config.database.url = Some("postgres://localhost/kalzit".into());
        let Err(e) = restore(&config, &backup, 1).await else { panic!("the restore went through") };
        assert!(e.to_string().contains("configured for PostgreSQL"), "{e:#}");
    }

    /// A restore that was cut off left the folders aside: the start names them.
    #[test]
    fn folders_left_aside_are_noticed() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::default();
        config.paths.data_dir = dir.path().join("data");
        config.paths.plugins_dir = Some(dir.path().join("own"));
        assert!(left_aside(&config).is_empty(), "no folder at all");
        let (acme, own) = (dir.path().join("data/acme"), dir.path().join("own"));
        for made in ["data/acme.before-restore-9", "data/acme.before-restore-10", "data/acme.before-restore-x", "own"] {
            std::fs::create_dir_all(dir.path().join(made)).unwrap();
        }
        std::fs::write(dir.path().join("data/acme.before-restore-11"), "a file").unwrap();
        assert_eq!(left_aside(&config), [(acme.clone(), Some(dir.path().join("data/acme.before-restore-10")))]);
        std::fs::rename(&own, dir.path().join("own.before-restore-10")).unwrap();
        std::fs::create_dir(&acme).unwrap();
        assert_eq!(left_aside(&config), [(own, Some(dir.path().join("own.before-restore-10")))]);
    }

    /// A folder of the backup has its name only when all of it is there. A cut before that is
    /// noticed at the start, also when there was no folder before the restore.
    #[test]
    fn a_folder_copied_in_part_is_noticed() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::default();
        config.paths.data_dir = dir.path().join("data");
        let (acme, half) = (dir.path().join("data/acme"), dir.path().join("data/acme.restoring"));
        // What a cut in the middle leaves.
        std::fs::create_dir_all(&half).unwrap();
        std::fs::write(half.join("old.enc"), "half").unwrap();
        assert_eq!(left_aside(&config), [(acme.clone(), None)]);
        // The next restore starts again.
        let from = dir.path().join("staged");
        std::fs::create_dir_all(from.join("deep")).unwrap();
        std::fs::write(from.join("deep/new.enc"), "whole").unwrap();
        place_folder(&from, &acme, None).unwrap();
        assert_eq!(std::fs::read(acme.join("deep/new.enc")).unwrap(), b"whole");
        assert!(!acme.join("old.enc").exists() && !half.exists());
        assert!(left_aside(&config).is_empty());
        // One that fails leaves nothing under the name of the folder, nor beside it.
        std::fs::remove_dir_all(&acme).unwrap();
        assert!(place_folder(&dir.path().join("none"), &acme, Some(dir.path())).is_err());
        assert!(!acme.exists() && !half.exists());
    }

    /// `kalzit backup restore` from an elevated prompt: the service still opens the plugins.
    #[cfg(windows)]
    #[test]
    fn plugins_restored_by_an_administrator_stay_open_to_the_service() {
        use crate::data_dir::acl;
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        let Some(sid) = acl::service_folder(&data) else { return };
        let from = root.path().join("staged");
        std::fs::create_dir_all(from.join("packages")).unwrap();
        std::fs::write(from.join("packages/plugin.js"), "x").unwrap();
        let plugins = data.join("plugins");
        place_folder(&from, &plugins, Some(&data)).unwrap();
        for path in [plugins.clone(), plugins.join("packages"), plugins.join("packages/plugin.js")] {
            acl::assert_private_for(&path, &sid);
        }
    }

    #[test]
    fn only_backup_entries_are_restored() {
        for ok in ["kalzit.db", "kalzit.toml", "README.txt", "acme/certificate.enc", "plugins/packages/a/b.js"] {
            assert!(allowed_entry(ok), "{ok}");
        }
        for bad in
            ["../kalzit.db", "/etc/passwd", "acme/../../x", "secrets.key", "C:/x", "acme\\x", "plugins//x", "updates/x"]
        {
            assert!(!allowed_entry(bad), "{bad}");
        }
    }
}
