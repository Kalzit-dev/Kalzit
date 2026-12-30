//! Putting a release in place and returning from it: the files under `<data dir>/updates`, the
//! database backup, the binary swap, the plan the next start reads, kept versions and the
//! history. Everything here works on paths, so tests run it on a temporary directory with fake
//! binaries.
//!
//! Layout of `<data dir>/updates`:
//!
//! | Path | What |
//! |---|---|
//! | `staging/` | the downloaded or uploaded release, signatures verified (`staging.rs`) |
//! | `versions/<version>/` | the signed manifest of an installed release, and once it was left its binary with `info.json` (schema, backup, SHA-256), for a return |
//! | `backups/` | database backups (mode 0600 on Unix) with a `.json` record each |
//! | `plan.json` | the switch in progress, read by the next start (`boot.rs`) |
//! | `history.json` | installed and returned versions, newest first |
//! | `state.json` | the last check and a planned installation |
//!
//! Nothing read from these folders is trusted for what it does: a binary is copied once from an
//! open file into the binary's own folder and checked there against a signed or recorded SHA-256
//! before it runs or replaces anything (`place_binary`), paths are derived from versions and file
//! names rather than taken from JSON, and backups are only taken from `backups/`.

use std::fs;
use std::io::{self, Read, Seek, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::UpdateError;
use super::platform::Platform;
use super::signing::{self, TrustedKeys};
use crate::error::ApiResult;

/// The most history entries kept.
const MAX_HISTORY: usize = 50;
/// The plan format this build writes and reads.
pub const PLAN_FORMAT: u32 = 2;
const MANIFEST_RECORD: &str = "manifest.json";
const SIGNATURE_RECORD: &str = "manifest.json.sig";

#[derive(Clone, Debug)]
pub struct Layout {
    root: PathBuf,
}

impl Layout {
    pub fn new(data_dir: &Path) -> Self {
        Self { root: data_dir.join("updates") }
    }

    /// The data directory `new` got.
    pub fn data_dir(&self) -> &Path {
        self.root.parent().unwrap_or(&self.root)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn staging(&self) -> PathBuf {
        self.root.join("staging")
    }

    pub fn versions(&self) -> PathBuf {
        self.root.join("versions")
    }

    pub fn backups(&self) -> PathBuf {
        self.root.join("backups")
    }

    pub fn plan_file(&self) -> PathBuf {
        self.root.join("plan.json")
    }

    pub fn history_file(&self) -> PathBuf {
        self.root.join("history.json")
    }

    pub fn state_file(&self) -> PathBuf {
        self.root.join("state.json")
    }
}

/// Creates `path` as a new file: a stale one is removed first, and `create_new` never follows a
/// link someone left in its place.
fn create_fresh(path: &Path) -> io::Result<fs::File> {
    match fs::remove_file(path) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    fs::OpenOptions::new().write(true).create_new(true).open(path)
}

/// Opens a file the service account may control (in the data directory) for reading: a link in
/// its place is refused rather than followed (Unix `O_NOFOLLOW`, Windows a reparse point opened
/// as itself), opening does not block on a FIFO (`O_NONBLOCK`), and what was opened must be a
/// regular file.
pub fn open_regular(path: &Path) -> io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // FILE_FLAG_OPEN_REPARSE_POINT
        options.custom_flags(0x0020_0000);
    }
    let file = options.open(path)?;
    let meta = file.metadata()?;
    if !meta.file_type().is_file() || meta.file_type().is_symlink() {
        return Err(io::Error::other(format!("{} is not a regular file", path.display())));
    }
    Ok(file)
}

fn read_regular(path: &Path) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    open_regular(path)?.read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// Unix: readable and writable by the owner only.
fn private(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
    }
    let _ = path;
    Ok(())
}

/// Writes `value` as JSON through a new temporary file and a rename, so a reader never sees half
/// a file.
pub fn write_json<T: Serialize + ?Sized>(path: &Path, value: &T) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    let bytes = serde_json::to_vec_pretty(value).map_err(io::Error::other)?;
    {
        let mut file = create_fresh(&tmp)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
    }
    fs::rename(&tmp, path)
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    let bytes = fs::read(path).ok()?;
    match serde_json::from_slice(&bytes) {
        Ok(value) => Some(value),
        Err(e) => {
            tracing::warn!("ignoring {}: {e}", path.display());
            None
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlanKind {
    /// To a newer release.
    Update,
    /// Back to a kept version.
    Rollback,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlanState {
    /// The new binary is in place; its first start begins the trial.
    Swapped,
    /// The new binary started and has not confirmed its health yet. A start that finds this
    /// state returns: the trial ended without a confirmation (a crash, a kill).
    Trial,
    /// The trial failed; the next start returns.
    RollbackRequested,
    /// The previous binary and database are back; the previous version records it at its start.
    RolledBack,
}

/// A switch between two versions, from the moment the new binary is in place until it confirmed
/// its health or Kalzit returned.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    /// `PLAN_FORMAT`.
    pub format: u32,
    pub kind: PlanKind,
    pub from: String,
    pub to: String,
    /// The binary that runs Kalzit.
    pub exe: PathBuf,
    /// SHA-256 and size of the kept binary of `from` (`versions/<from>/<binary name>`), checked
    /// before it is put back.
    pub previous_sha256: String,
    pub previous_size: u64,
    /// The file name in `backups/` of the database backup taken before the switch (SQLite).
    pub backup: Option<String>,
    /// The SQLite database file; `None` for PostgreSQL.
    pub database: Option<PathBuf>,
    /// The schema version of `from`.
    pub schema: i64,
    /// PostgreSQL: the new version changed the schema, so the previous binary could not start
    /// on it; Kalzit then keeps the new version instead of returning.
    #[serde(default)]
    pub migrated: bool,
    pub state: PlanState,
    pub created_at: i64,
    /// How long the new version has to report healthy.
    pub health_timeout_secs: u64,
    /// Who started it, for the audit log.
    pub actor: Option<String>,
    /// Why Kalzit returned.
    pub error: Option<String>,
    /// `online` (downloaded), `offline` (uploaded) or `kept` (a return to a kept version).
    pub source: String,
    /// Started by a planned installation.
    pub scheduled: bool,
    /// The return was written to the history (the audit entry may still be missing).
    #[serde(default)]
    pub recorded: bool,
}

/// The plan, if there is one. A plan that cannot be read, or one of another format, is an error:
/// a switch is in progress that this build does not understand.
pub fn read_plan_checked(layout: &Layout) -> Result<Option<Plan>, String> {
    let bytes = match fs::read(layout.plan_file()) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("reading {}: {e}", layout.plan_file().display())),
    };
    let plan: Plan = serde_json::from_slice(&bytes)
        .map_err(|e| format!("{} is not a plan this version understands: {e}", layout.plan_file().display()))?;
    if plan.format != PLAN_FORMAT {
        return Err(format!(
            "{} has format {}, this version writes {PLAN_FORMAT}",
            layout.plan_file().display(),
            plan.format
        ));
    }
    Ok(Some(plan))
}

/// The plan for callers that only look at it; an unreadable one is logged and treated as none.
pub fn read_plan(layout: &Layout) -> Option<Plan> {
    read_plan_checked(layout).unwrap_or_else(|e| {
        tracing::error!("{e}");
        None
    })
}

pub fn write_plan(layout: &Layout, plan: &Plan) -> io::Result<()> {
    write_json(&layout.plan_file(), plan)
}

pub fn remove_plan(layout: &Layout) {
    if let Err(e) = fs::remove_file(layout.plan_file())
        && e.kind() != io::ErrorKind::NotFound
    {
        tracing::warn!("removing the update plan failed: {e}");
    }
}

/// Keeps a plan that no longer fits the running version aside, for the operator to look at.
pub fn archive_plan(layout: &Layout, now: i64, why: &str) {
    let target = layout.root().join(format!("plan-{now}.{why}.json"));
    if let Err(e) = fs::rename(layout.plan_file(), &target) {
        tracing::warn!("moving the update plan aside failed: {e}");
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DatabaseKind {
    Sqlite,
    Postgres,
}

impl DatabaseKind {
    pub fn name(self) -> &'static str {
        match self {
            DatabaseKind::Sqlite => "sqlite",
            DatabaseKind::Postgres => "postgres",
        }
    }
}

pub fn database_kind(url: &str) -> DatabaseKind {
    if url.starts_with("sqlite:") { DatabaseKind::Sqlite } else { DatabaseKind::Postgres }
}

/// The SQLite database file, `None` for PostgreSQL and in-memory databases.
pub fn sqlite_file(url: &str) -> Option<PathBuf> {
    crate::db::sqlite_file(url)
}

/// The newest migration applied to Kalzit's database. Two versions with the same number can use
/// the same database.
pub async fn schema_version(db: &sqlx::AnyPool) -> ApiResult<i64> {
    let (version,): (i64,) =
        sqlx::query_as("SELECT COALESCE(MAX(version), 0) FROM _sqlx_migrations WHERE success").fetch_one(db).await?;
    Ok(version)
}

/// Why a backup was taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BackupKind {
    /// Before a switch away from `version`.
    Switch,
    /// Asked for on the Updates page.
    Manual,
}

/// What `backups/<file>.json` records next to a backup.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupMeta {
    /// The version that wrote the database.
    pub version: String,
    pub at: i64,
    pub kind: BackupKind,
    /// The user who asked for a manual backup.
    pub by: Option<String>,
}

/// A backup as the Updates page lists it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub file: String,
    pub size: u64,
    #[serde(flatten)]
    pub meta: BackupMeta,
}

fn meta_path(backup: &Path) -> PathBuf {
    backup.with_file_name(format!("{}.json", backup.file_name().unwrap_or_default().to_string_lossy()))
}

/// The backup file `name` in `backups/`: a plain file name of a regular file, never a link.
pub fn backup_path(layout: &Layout, name: &str) -> Option<PathBuf> {
    let plain = !name.is_empty()
        && name.ends_with(".db")
        && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        && !name.starts_with('.');
    if !plain {
        return None;
    }
    let path = layout.backups().join(name);
    let meta = fs::symlink_metadata(&path).ok()?;
    (meta.file_type().is_file()).then_some(path)
}

/// A consistent copy of the SQLite database (`VACUUM INTO`, safe while the server runs), in
/// `backups/` with mode 0600 on Unix, and its `.json` record. Answers the file name; `None` for
/// PostgreSQL, which Kalzit cannot back up itself.
pub async fn backup_database(
    db: &sqlx::AnyPool,
    url: &str,
    layout: &Layout,
    version: &semver::Version,
    now: i64,
    kind: BackupKind,
    by: Option<String>,
) -> Result<Option<String>, UpdateError> {
    if sqlite_file(url).is_none() {
        return Ok(None);
    }
    let failed = |e: io::Error| UpdateError::BackupFailed(e.to_string());
    let dir = layout.backups();
    fs::create_dir_all(&dir).map_err(failed)?;
    let prefix = match kind {
        BackupKind::Switch => "kalzit",
        BackupKind::Manual => "manual",
    };
    let name = format!("{prefix}-{version}-{now}.db");
    let target = dir.join(&name);
    // VACUUM INTO creates the file itself, inside the private data directory; it is narrowed to
    // the owner right after.
    let path =
        target.to_str().ok_or_else(|| UpdateError::BackupFailed("the data directory path is not UTF-8".into()))?;
    sqlx::query("VACUUM INTO $1").bind(path).execute(db).await.map_err(|e| UpdateError::BackupFailed(e.to_string()))?;
    private(&target).map_err(failed)?;
    let meta = BackupMeta { version: version.to_string(), at: now, kind, by };
    write_json(&meta_path(&target), &meta).map_err(failed)?;
    private(&meta_path(&target)).map_err(failed)?;
    Ok(Some(name))
}

/// Every backup with its record, newest first.
pub fn list_backups(layout: &Layout) -> Vec<BackupInfo> {
    let Ok(entries) = fs::read_dir(layout.backups()) else { return Vec::new() };
    let mut out: Vec<BackupInfo> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let path = backup_path(layout, &name)?;
            let meta = read_json::<BackupMeta>(&meta_path(&path))?;
            let size = e.metadata().ok()?.len();
            Some(BackupInfo { file: name, size, meta })
        })
        .collect();
    out.sort_by_key(|b| std::cmp::Reverse(b.meta.at));
    out
}

fn remove_backup(path: &Path) {
    for file in [path.to_path_buf(), meta_path(path)] {
        if let Err(e) = fs::remove_file(&file)
            && e.kind() != io::ErrorKind::NotFound
        {
            tracing::warn!("removing the backup {} failed: {e}", file.display());
        }
    }
}

/// What a restore writes down before it moves anything, in `<database>.restoring`: with it the
/// next start can tell which database is in place when the restore was cut off.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Restoring {
    /// The number in the names of its files (`RestoreFiles`).
    number: u32,
    /// The SHA-256 of the old database file, "none" without one.
    old: String,
    /// The SHA-256 of the backup; empty until its copy is complete, and until then nothing of the
    /// old database is moved.
    new: String,
    /// The size of the old database's WAL, written with `new`: without that file the old database
    /// misses the changes only it held.
    #[serde(default)]
    wal: u64,
    /// An earlier restore that was cut off and could not be settled. Its files stay until this
    /// one's backup is in place.
    earlier: Option<Box<Restoring>>,
}

/// Which database a restore that was cut off left behind.
#[derive(Debug, PartialEq)]
enum InPlace {
    Old,
    New,
    Unclear,
}

/// A file next to `database` whose name goes on with `suffix`.
fn beside(database: &Path, suffix: &str) -> io::Result<PathBuf> {
    let name = database.file_name().ok_or_else(|| io::Error::other("the database path has no file name"))?;
    Ok(database.with_file_name(format!("{}{suffix}", name.to_string_lossy())))
}

/// The files one restore keeps next to the database while it runs.
struct RestoreFiles {
    /// The copy of the backup until it takes the database's place.
    tmp: PathBuf,
    /// The WAL and shared memory file of the old database, each with its place while set aside.
    sides: [(PathBuf, PathBuf); 2],
}

impl RestoreFiles {
    fn of(database: &Path, number: u32) -> io::Result<Self> {
        let end = if number == 1 { String::new() } else { format!("-{number}") };
        let side = |s: &str| -> io::Result<(PathBuf, PathBuf)> {
            Ok((beside(database, s)?, beside(database, &format!("{s}.before-restore{end}"))?))
        };
        Ok(Self { tmp: beside(database, &format!(".restore{end}"))?, sides: [side("-wal")?, side("-shm")?] })
    }

    /// The first number none of whose files is there: nothing of an earlier restore is written over.
    fn free_number(database: &Path) -> io::Result<u32> {
        for number in 1.. {
            let files = Self::of(database, number)?;
            if !files.tmp.try_exists()? && !files.sides[0].1.try_exists()? && !files.sides[1].1.try_exists()? {
                return Ok(number);
            }
        }
        Err(io::Error::other("too many files of restores that were cut off"))
    }

    /// Compares the database file with what the restore wrote down. Called only when something
    /// depends on the answer: it reads the whole file.
    fn in_place(&self, database: &Path, restoring: &Restoring) -> io::Result<InPlace> {
        if restoring.new.is_empty() {
            return Ok(InPlace::Old);
        }
        let now = fingerprint(database)?;
        let [(wal, kept), _] = &self.sides;
        // The copy goes with the last rename: without it the old database is not expected.
        let old = now == restoring.old && self.tmp.try_exists()?;
        Ok(if old && size(kept)? > 0 && size(wal)? > 0 {
            // Someone opened the old database and wrote to it.
            InPlace::Unclear
        } else if old {
            InPlace::Old
        } else if now == restoring.new {
            InPlace::New
        } else {
            InPlace::Unclear
        })
    }

    /// Whether the old database is in place without the WAL it had: a folder copied without that
    /// file. Once the backup is in place nobody needs it.
    fn wal_is_missing(&self, database: &Path, restoring: &Restoring) -> io::Result<bool> {
        let [(wal, kept), _] = &self.sides;
        if restoring.wal == 0 || size(wal)? > 0 || size(kept)? > 0 {
            return Ok(false);
        }
        if self.tmp.try_exists()? {
            return Ok(true);
        }
        let now = fingerprint(database)?;
        Ok(now == restoring.old && now != restoring.new)
    }
}

/// The SHA-256 of a database file, "none" without one.
fn fingerprint(database: &Path) -> io::Result<String> {
    match fs::metadata(database) {
        Ok(meta) if !meta.is_file() => Ok("not a file".into()),
        Ok(_) => crate::plugins::package::sha256_file(database),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok("none".into()),
        Err(e) => Err(e),
    }
}

/// The size of a file, 0 without one. SQLite makes an empty WAL when it opens a database, before
/// it writes: an empty one holds nothing.
fn size(path: &Path) -> io::Result<u64> {
    match fs::metadata(path) {
        Ok(meta) => Ok(meta.len()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(0),
        Err(e) => Err(e),
    }
}

fn sync_beside(database: &Path) -> io::Result<()> {
    let dir = database.parent().filter(|d| !d.as_os_str().is_empty()).unwrap_or(Path::new("."));
    super::staging::sync_dir(dir)
}

/// Replaces the marker in one step: a cut leaves the one before or this one, never half of it.
fn write_marker(database: &Path, restoring: &Restoring) -> io::Result<()> {
    let fresh = beside(database, ".restoring.new")?;
    let mut file = create_fresh(&fresh)?;
    file.write_all(&serde_json::to_vec(restoring).map_err(io::Error::other)?)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&fresh, beside(database, ".restoring")?)?;
    sync_beside(database)
}

/// Removes a file nothing depends on any more; false with a warning when that fails.
fn tidy(path: &Path) -> bool {
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => {
            tracing::warn!("{} is left over from a restore and cannot be removed: {e}", path.display());
            false
        }
        _ => true,
    }
}

/// Removes what a restore and the unsettled ones before it kept, and then the marker, once the
/// backup is in place: replaying the old WAL there would destroy the database. A file that cannot
/// be removed is only a warning, unless it and the marker both stay: a later start, after the
/// database has changed, could then no longer tell what happened.
fn finish_restore(database: &Path, restoring: &Restoring, step: &mut dyn FnMut()) -> io::Result<()> {
    let mut settled = restoring.earlier.is_none();
    let mut next = Some(restoring);
    while let Some(one) = next {
        let files = RestoreFiles::of(database, one.number)?;
        settled &= tidy(&files.sides[0].1);
        tidy(&files.sides[1].1);
        tidy(&files.tmp);
        next = one.earlier.as_deref();
    }
    step();
    let marker = beside(database, ".restoring")?;
    match fs::remove_file(&marker) {
        Err(e) if e.kind() != io::ErrorKind::NotFound && !settled => Err(io::Error::new(
            e.kind(),
            format!("the restore is complete, but {} cannot be removed: {e}", marker.display()),
        )),
        Err(e) if e.kind() != io::ErrorKind::NotFound => {
            tracing::warn!("{} is left over from a restore and cannot be removed: {e}", marker.display());
            Ok(())
        }
        _ => sync_beside(database),
    }
}

/// Ends a restore that was cut off, as far as it is certain which database is in place; answers
/// the restore when it is not, and then changes nothing.
fn settle(database: &Path) -> io::Result<Option<Restoring>> {
    let marker = beside(database, ".restoring")?;
    loop {
        let restoring: Restoring = match fs::read(&marker) {
            Ok(text) => serde_json::from_slice(&text).map_err(|e| {
                io::Error::other(format!(
                    "{} is damaged ({e}). It belongs to a restore that was interrupted; which database is in place is \
                     not known. Move it to another folder, then restore the backup again with `kalzit backup restore`",
                    marker.display()
                ))
            })?,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        tidy(&beside(database, ".restoring.new")?);
        let files = RestoreFiles::of(database, restoring.number)?;
        let [(wal, kept), (_, kept_shm)] = &files.sides;
        let nothing_kept = size(kept)? == 0;
        // Without changes set aside either database can be opened as it is.
        let in_place = if files.wal_is_missing(database, &restoring)? {
            InPlace::Unclear
        } else if nothing_kept && restoring.earlier.is_none() {
            InPlace::Old
        } else {
            files.in_place(database, &restoring)?
        };
        match in_place {
            InPlace::Unclear => return Ok(Some(restoring)),
            InPlace::New => finish_restore(database, &restoring, &mut || {})?,
            InPlace::Old => {
                if nothing_kept {
                    tidy(kept);
                } else {
                    fs::rename(kept, wal)?;
                    sync_beside(database)?;
                    tracing::warn!(
                        "a restore of {} was interrupted before the backup was in place; the database is as it was \
                         before. To restore the backup, start the restore again",
                        database.display()
                    );
                }
                // SQLite makes the shared memory file again from the WAL.
                tidy(kept_shm);
                tidy(&files.tmp);
                match restoring.earlier {
                    Some(earlier) => {
                        write_marker(database, &earlier)?;
                        continue;
                    }
                    None => {
                        tidy(&marker);
                    }
                }
            }
        }
        return Ok(None);
    }
}

/// Ends a restore that was cut off (a power cut, a killed process): while the old database is
/// still in place its set-aside WAL goes back, with the changes only it holds; once the restored
/// one is in place the old WAL is removed. The hashes in the marker (`Restoring`) tell the two
/// apart. For any other file this fails and leaves everything where it is: opening it could hide
/// that the latest changes are missing. Runs before every opening of Kalzit's own database
/// (`db::connect_tuned`, `db_copy::copy`) and before a restore; without a marker it does nothing.
pub fn settle_restore(database: &Path) -> io::Result<()> {
    let Some(restoring) = settle(database)? else { return Ok(()) };
    let mut kept = Vec::new();
    let mut next = Some(&restoring);
    while let Some(one) = next {
        let files = RestoreFiles::of(database, one.number)?;
        let file = files.sides[0].1.display();
        if size(&files.sides[0].1)? > 0 {
            kept.push(file.to_string());
        } else if files.wal_is_missing(database, one)? {
            kept.push(format!("{file}, which is missing (was the folder copied without it?)"));
        }
        next = one.earlier.as_deref();
    }
    let kept = if kept.is_empty() { "no file any more".into() } else { kept.join(" and ") };
    Err(io::Error::other(format!(
        "a restore was interrupted, and it is not certain which database {} is now: the file was changed or replaced \
         since, or a file next to it is missing. Changes of the database from before that may be missing in it are \
         in {kept}. Nothing was changed. Restore a backup with `kalzit backup restore <file> --yes`, which also takes \
         a .db file from updates/backups; or, to use the database as it is, without those changes, move {} to another \
         folder and start again",
        database.display(),
        beside(database, ".restoring")?.display()
    )))
}

/// Puts a backup in place of the SQLite database. Only while no connection is open: at a start
/// before the database opens, or after the server stopped. The WAL and shared memory files go
/// first, so the old WAL is never replayed onto the restored file. They are only set aside until
/// the backup is in place: when that fails, the old database keeps the changes in its WAL, and when
/// the process ends in between, `settle_restore` finishes the work. The old file and the backup are
/// each read once for their hashes.
pub fn restore_database(backup: &Path, database: &Path) -> io::Result<()> {
    restore_with(backup, database, &mut || {})
}

/// `restore_database`; `step` runs after each step (tests end the work there).
fn restore_with(backup: &Path, database: &Path, step: &mut dyn FnMut()) -> io::Result<()> {
    let earlier = settle(database)?;
    if earlier.is_some() {
        tracing::warn!(
            "an earlier restore of {} was interrupted and left it unclear which database is in place; what it set \
             aside is removed once this backup is in place",
            database.display()
        );
    }
    let mut source = open_regular(backup)?;
    let number = RestoreFiles::free_number(database)?;
    let files = RestoreFiles::of(database, number)?;
    let mut restoring = Restoring { number, earlier: earlier.map(Box::new), ..Default::default() };
    // Gives the marker back as it was; when that fails, the next start does it.
    let give_up = |restoring: &Restoring| {
        tidy(&files.tmp);
        match &restoring.earlier {
            Some(earlier) => {
                if let Err(e) = write_marker(database, earlier) {
                    tracing::warn!("writing down the earlier restore of {} failed: {e}", database.display());
                }
            }
            None => {
                let _ = beside(database, ".restoring").map(|marker| tidy(&marker));
            }
        }
    };
    let mut prepare = || -> io::Result<()> {
        write_marker(database, &restoring)?;
        step();
        restoring.old = fingerprint(database)?;
        let mut out = create_fresh(&files.tmp)?;
        let copied = copy_hashed(&mut source, &mut out)?;
        out.sync_all()?;
        private(&files.tmp)?;
        restoring.new = copied;
        restoring.wal = size(&files.sides[0].0)?;
        write_marker(database, &restoring)?;
        step();
        Ok(())
    };
    if let Err(e) = prepare() {
        give_up(&restoring);
        return Err(e);
    }
    let mut aside = Vec::new();
    let placed = files
        .sides
        .iter()
        .try_for_each(|(side, kept)| {
            match fs::rename(side, kept) {
                Ok(()) => aside.push((side, kept)),
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(e) => return Err(e),
            }
            step();
            Ok(())
        })
        .and_then(|()| sync_beside(database))
        .and_then(|()| fs::rename(&files.tmp, database));
    if let Err(e) = placed {
        let mut undone = true;
        for (side, kept) in &aside {
            if let Err(e) = fs::rename(kept, side) {
                undone = false;
                tracing::error!("putting {} back from {} failed: {e}", side.display(), kept.display());
            }
        }
        // Otherwise the marker and the copy stay, and the next start puts the WAL back.
        if undone {
            give_up(&restoring);
        }
        return Err(e);
    }
    step();
    // The backup is in place: what is left to do, the next start does as well.
    if let Err(e) = sync_beside(database).and_then(|()| finish_restore(database, &restoring, step)) {
        tracing::warn!("removing what the restore of {} set aside failed: {e}", database.display());
    }
    Ok(())
}

/// Copies the database to `<database>.before-restore-<now>` before a person restores another one,
/// with the changes of its WAL, so the one file can be restored again. Only when SQLite cannot fold
/// them in does a copy of the WAL stay beside it: as `-wal` when it cannot read the database, as
/// `UNREAD_WAL` when it cannot read the WAL. After a restore that was
/// cut off and cannot be settled, the changes set aside then are copied as well: nobody knows whose
/// they are. The copies get their names when they are complete, the database last. Answers them, the
/// database first; none when there is no database.
pub async fn keep_database(database: &Path, now: i64) -> io::Result<Vec<PathBuf>> {
    let unsettled = settle(database)?;
    if !database.try_exists()? {
        return Ok(Vec::new());
    }
    let kept = beside(database, &format!(".before-restore-{now}"))?;
    // One name for all: what a cut leaves, the next restore replaces.
    let part = beside(database, ".before-restore.part")?;
    let mut parts = vec![(part.clone(), kept.clone())];
    let mut done = Vec::new();
    let copied = async {
        // Never over a file that is there.
        if kept.try_exists()? {
            return Err(io::Error::new(io::ErrorKind::AlreadyExists, format!("{} exists already", kept.display())));
        }
        if let Some(suffix) = copy_with_wal(database, &part).await? {
            parts.push((beside(&part, suffix)?, beside(&kept, suffix)?));
        }
        let mut next = unsettled.as_ref();
        while let Some(one) = next {
            let aside = &RestoreFiles::of(database, one.number)?.sides[0].1;
            if size(aside)? > 0 {
                let name = format!(".changes-{}", one.number);
                parts.push((beside(&part, &name)?, beside(&kept, &name)?));
                copy_private(aside, &beside(&part, &name)?)?;
            }
            next = one.earlier.as_deref();
        }
        for (from, to) in parts.iter().rev() {
            fs::rename(from, to)?;
            done.insert(0, to.clone());
        }
        sync_beside(database)
    }
    .await;
    if let Err(e) = copied {
        let _ = tidy_database(&part);
        for path in parts.iter().map(|(from, _)| from).chain(&done) {
            tidy(path);
        }
        return Err(e);
    }
    Ok(done)
}

/// The name of a kept WAL that SQLite does not read. Not `-wal`: the database beside it is whole
/// without it, and `kalzit backup restore` takes no database with a WAL.
pub const UNREAD_WAL: &str = ".unread-wal";

/// A WAL of this size has a header and no changes; each of its frames is a header and a page.
const WAL_HEADER_BYTES: u64 = 32;
const WAL_FRAME_HEADER_BYTES: u64 = 24;

/// Copies the database to `to` with the changes of its WAL in it. When SQLite cannot read all of
/// them, a copy of the WAL is beside `to`; answers how its name goes on.
async fn copy_with_wal(database: &Path, to: &Path) -> io::Result<Option<&'static str>> {
    let (wal, to_wal, unread) = (beside(database, "-wal")?, beside(to, "-wal")?, beside(to, UNREAD_WAL)?);
    tidy_database(to)?;
    tidy(&unread);
    copy_private(database, to)?;
    if size(&wal)? == 0 {
        return Ok(None);
    }
    copy_private(&wal, &to_wal)?;
    match fold_wal(to).await {
        Ok(frames) => {
            fs::OpenOptions::new().write(true).open(to)?.sync_all()?;
            let whole = if frames > 0 { !commit_behind(&wal, frames)? } else { size(&wal)? <= WAL_HEADER_BYTES };
            if whole {
                return Ok(None);
            }
            tracing::warn!("SQLite does not read every change in {}: a copy is kept", wal.display());
            copy_private(&wal, &unread)?;
            Ok(Some(UNREAD_WAL))
        }
        Err(e) => {
            tracing::warn!("the changes in {} stay in a file of their own: {e}", wal.display());
            tidy_database(to)?;
            copy_private(database, to)?;
            copy_private(&wal, &to_wal)?;
            Ok(Some("-wal"))
        }
    }
}

/// Whether the WAL ends a change behind the first `frames`, which are all SQLite reads: it stops at
/// a damaged frame without an error. Frames of an earlier round of the WAL carry other salts, and
/// those of a change that never ended have no size of the database.
fn commit_behind(wal: &Path, frames: i64) -> io::Result<bool> {
    let mut file = fs::File::open(wal)?;
    let size = file.metadata()?.len();
    let mut header = [0; WAL_HEADER_BYTES as usize];
    file.read_exact(&mut header)?;
    let page = u32::from_be_bytes([header[8], header[9], header[10], header[11]]);
    let frame_bytes = WAL_FRAME_HEADER_BYTES + u64::from(page);
    let mut at = WAL_HEADER_BYTES + frames.unsigned_abs() * frame_bytes;
    while at + frame_bytes <= size {
        let mut frame = [0; WAL_FRAME_HEADER_BYTES as usize];
        file.seek(io::SeekFrom::Start(at))?;
        file.read_exact(&mut frame)?;
        if frame[8..16] == header[16..24] && frame[4..8] != [0; 4] {
            return Ok(true);
        }
        at += frame_bytes;
    }
    Ok(false)
}

/// Writes the changes of the WAL into the database and removes the WAL; answers how many pages
/// SQLite read in it. It takes a WAL with a damaged start for an empty one, without an error.
async fn fold_wal(database: &Path) -> sqlx::Result<i64> {
    use sqlx::{ConnectOptions, Connection};
    let mut db = sqlx::sqlite::SqliteConnectOptions::new().filename(database).connect().await?;
    let folded = async {
        // Passive: the other kinds answer 0 once they have emptied the WAL.
        let (_, frames, _): (i64, i64, i64) =
            sqlx::query_as("PRAGMA wal_checkpoint(PASSIVE)").fetch_one(&mut db).await?;
        let (mode,): (String,) = sqlx::query_as("PRAGMA journal_mode = DELETE").fetch_one(&mut db).await?;
        Ok::<_, sqlx::Error>((frames, mode))
    }
    .await;
    // Closed on every path: Windows cannot remove a file that is still open.
    let closed = db.close().await;
    let (frames, mode) = folded?;
    closed?;
    if mode == "delete" { Ok(frames) } else { Err(sqlx::Error::Protocol(format!("the journal mode is still {mode}"))) }
}

fn copy_private(from: &Path, to: &Path) -> io::Result<()> {
    let mut out = create_fresh(to)?;
    private(to)?;
    io::copy(&mut fs::File::open(from)?, &mut out)?;
    out.sync_all()
}

/// Removes a copy of a database with the files SQLite makes beside it.
fn tidy_database(copy: &Path) -> io::Result<()> {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        tidy(&beside(copy, suffix)?);
    }
    Ok(())
}

/// Copies `source` into `out`; answers the SHA-256 of what was copied.
fn copy_hashed(source: &mut impl Read, out: &mut impl Write) -> io::Result<String> {
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        let n = source.read(&mut buffer)?;
        if n == 0 {
            return Ok(hex::encode(hasher.finalize()));
        }
        hasher.update(&buffer[..n]);
        out.write_all(&buffer[..n])?;
    }
}

/// The name of the copy next to the binary: hidden, and with the binary's extension so Windows
/// can start it for the smoke test (`.kalzit.new`, `.kalzit.new.exe`).
fn placed_name(exe: &Path) -> io::Result<PathBuf> {
    let dir = exe.parent().ok_or_else(|| io::Error::other("the binary path has no directory"))?;
    let stem = exe.file_stem().ok_or_else(|| io::Error::other("the binary path has no file name"))?.to_string_lossy();
    let ext = exe.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    Ok(dir.join(format!(".{stem}.new{ext}")))
}

/// A new binary copied into the running binary's folder and checked, not yet in place. Dropped
/// without `commit`, the copy is removed.
#[derive(Debug)]
pub struct PlacedBinary {
    path: PathBuf,
    done: bool,
}

impl PlacedBinary {
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Moves the copy over `exe`. On Windows the running binary cannot be replaced but can be
    /// renamed, so it moves aside first and is deleted at a later start (`clean_leftovers`).
    pub fn commit(mut self, exe: &Path) -> io::Result<()> {
        #[cfg(windows)]
        {
            let dir = exe.parent().ok_or_else(|| io::Error::other("the binary path has no directory"))?;
            let name = exe.file_name().unwrap_or_default().to_string_lossy();
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or_default();
            let aside = dir.join(format!(".{name}.old-{stamp}"));
            let moved = exe.exists();
            if moved {
                fs::rename(exe, &aside)?;
            }
            if let Err(e) = fs::rename(&self.path, exe) {
                if moved {
                    let _ = fs::rename(&aside, exe);
                }
                return Err(e);
            }
            // Fails while the old binary still runs; a later start removes it.
            let _ = fs::remove_file(&aside);
        }
        #[cfg(not(windows))]
        {
            fs::rename(&self.path, exe)?;
            if let Some(dir) = exe.parent()
                && let Ok(d) = fs::File::open(dir)
            {
                let _ = d.sync_all();
            }
        }
        self.done = true;
        Ok(())
    }
}

impl Drop for PlacedBinary {
    fn drop(&mut self) {
        if !self.done {
            let _ = fs::remove_file(&self.path);
        }
    }
}

/// Copies `source` into the folder of `exe` and checks the copy against `sha256` and `size`.
/// `source` is opened once and read once; what is checked, run and moved into place is the copy,
/// in a folder only whoever may replace the binary can write. The copy gets the old binary's
/// permissions on Unix.
pub fn place_binary(source: &Path, exe: &Path, sha256: &str, size: u64) -> Result<PlacedBinary, UpdateError> {
    let input = open_regular(source).map_err(|e| UpdateError::InstallFailed(e.to_string()))?;
    place_from(input, exe, sha256, size)
}

/// `place_binary` from a file opened by the caller (the command line opens it with the data
/// directory owner's rights and copies it with its own).
pub fn place_from(mut input: fs::File, exe: &Path, sha256: &str, size: u64) -> Result<PlacedBinary, UpdateError> {
    let failed = |e: io::Error| UpdateError::InstallFailed(e.to_string());
    let target = placed_name(exe).map_err(failed)?;
    let mut out = create_fresh(&target).map_err(failed)?;
    let placed = PlacedBinary { path: target, done: false };
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    let mut copied = 0u64;
    loop {
        let n = input.read(&mut buffer).map_err(failed)?;
        if n == 0 {
            break;
        }
        copied += n as u64;
        if copied > size {
            return Err(UpdateError::SizeMismatch);
        }
        hasher.update(&buffer[..n]);
        out.write_all(&buffer[..n]).map_err(failed)?;
    }
    out.sync_all().map_err(failed)?;
    drop(out);
    if copied != size {
        return Err(UpdateError::SizeMismatch);
    }
    if hex::encode(hasher.finalize()) != sha256 {
        return Err(UpdateError::HashMismatch);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(exe).map(|m| m.permissions().mode() & 0o777).unwrap_or(0o755) | 0o100;
        fs::set_permissions(placed.path(), fs::Permissions::from_mode(mode)).map_err(failed)?;
    }
    Ok(placed)
}

/// Removes binaries moved aside by earlier swaps (Windows) and copies left by an interrupted one.
pub fn clean_leftovers(exe: &Path) {
    let (Some(dir), Some(name)) = (exe.parent(), exe.file_name()) else { return };
    let name = name.to_string_lossy();
    let prefix_old = format!(".{name}.old-");
    let placed = placed_name(exe).ok().and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()));
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let file = entry.file_name().to_string_lossy().into_owned();
        if file.starts_with(&prefix_old) || Some(&file) == placed.as_ref() {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// SHA-256 (hex) and size of what `reader` yields.
fn hash_reader(reader: &mut impl Read) -> io::Result<(String, u64)> {
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    let mut size = 0u64;
    loop {
        let n = reader.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
        size += n as u64;
    }
    Ok((hex::encode(hasher.finalize()), size))
}

/// A binary kept for a return, as `versions/<version>/info.json` records it. Its path is always
/// `versions/<version>/<binary name>`, never read from here.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptVersion {
    pub version: String,
    /// `schema_version` while this version ran.
    pub schema: i64,
    /// The file name in `backups/` of the backup taken when this version was left.
    pub backup: Option<String>,
    pub kept_at: i64,
    /// Of the kept binary when it was kept.
    pub sha256: String,
    pub size: u64,
}

fn version_dir(layout: &Layout, version: &str) -> Option<PathBuf> {
    // Only real versions name folders, so a request cannot point outside `versions/`.
    semver::Version::parse(version).ok()?;
    Some(layout.versions().join(version))
}

/// The folder of `version`, created if needed; a link in its place is refused.
fn own_version_dir(layout: &Layout, version: &str) -> io::Result<PathBuf> {
    let dir = version_dir(layout, version).ok_or_else(|| io::Error::other("not a version"))?;
    fs::create_dir_all(&dir)?;
    if !fs::symlink_metadata(&dir)?.file_type().is_dir() {
        return Err(io::Error::other(format!("{} is not a folder", dir.display())));
    }
    Ok(dir)
}

/// Where the kept binary of `version` lives.
pub fn kept_binary(layout: &Layout, version: &str, exe: &Path) -> Option<PathBuf> {
    Some(version_dir(layout, version)?.join(exe.file_name()?))
}

/// Records the signed manifest of a release in the folder of its version, so the binary kept
/// when that version is left can be checked against it.
pub fn record_release(layout: &Layout, version: &str, manifest: &[u8], signature: &[u8]) -> io::Result<()> {
    let dir = own_version_dir(layout, version)?;
    for (name, bytes) in [(MANIFEST_RECORD, manifest), (SIGNATURE_RECORD, signature)] {
        let tmp = dir.join(format!("{name}.tmp"));
        let mut file = create_fresh(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, dir.join(name))?;
    }
    Ok(())
}

/// Copies the running binary `exe` into the folder of `version` and records its SHA-256, size,
/// schema and backup.
pub fn keep_version(
    layout: &Layout,
    exe: &Path,
    version: &str,
    schema: i64,
    backup: Option<String>,
    now: i64,
) -> io::Result<KeptVersion> {
    keep_version_from(layout, fs::File::open(exe)?, exe, version, schema, backup, now)
}

/// `keep_version` from the binary opened by the caller.
pub fn keep_version_from(
    layout: &Layout,
    mut input: fs::File,
    exe: &Path,
    version: &str,
    schema: i64,
    backup: Option<String>,
    now: i64,
) -> io::Result<KeptVersion> {
    let dir = own_version_dir(layout, version)?;
    let name = exe.file_name().ok_or_else(|| io::Error::other("the binary path has no file name"))?;
    let binary = dir.join(name);
    let tmp = dir.join(format!("{}.tmp", name.to_string_lossy()));
    let mut out = create_fresh(&tmp)?;
    let (sha256, size) = {
        let mut hasher = Sha256::new();
        let mut buffer = vec![0u8; 64 * 1024];
        let mut size = 0u64;
        loop {
            let n = input.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hasher.update(&buffer[..n]);
            out.write_all(&buffer[..n])?;
            size += n as u64;
        }
        (hex::encode(hasher.finalize()), size)
    };
    out.sync_all()?;
    drop(out);
    fs::rename(&tmp, &binary)?;
    let kept = KeptVersion { version: version.to_string(), schema, backup, kept_at: now, sha256, size };
    write_json(&dir.join("info.json"), &kept)?;
    Ok(kept)
}

pub fn kept_version(layout: &Layout, version: &str) -> Option<KeptVersion> {
    let dir = version_dir(layout, version)?;
    read_json::<KeptVersion>(&dir.join("info.json")).filter(|k| k.version == version)
}

/// A kept binary with the SHA-256 it must have.
#[derive(Debug)]
pub struct KeptBinary {
    pub path: PathBuf,
    pub sha256: String,
    pub size: u64,
    /// The hash comes from the release's signed manifest, not only from `info.json`.
    pub signed: bool,
}

/// The kept binary of `version` and the hash it must have: from the version's signed manifest
/// when one is recorded and verifies, else from `info.json`.
pub fn verify_kept(
    layout: &Layout,
    version: &str,
    exe: &Path,
    keys: &TrustedKeys,
    platform: &Platform,
) -> Result<KeptBinary, UpdateError> {
    let unavailable = || UpdateError::RollbackUnavailable(version.to_string());
    let info = kept_version(layout, version).ok_or_else(unavailable)?;
    let dir = version_dir(layout, version).ok_or_else(unavailable)?;
    let path = kept_binary(layout, version, exe).ok_or_else(unavailable)?;
    if !fs::symlink_metadata(&path).map(|m| m.file_type().is_file()).unwrap_or(false) {
        return Err(unavailable());
    }
    let signed = match (read_regular(&dir.join(MANIFEST_RECORD)), read_regular(&dir.join(SIGNATURE_RECORD))) {
        (Ok(manifest), Ok(signature)) => signing::verify_manifest(keys, &manifest, &signature)
            .ok()
            .filter(|m| m.version == version)
            .and_then(|m| super::staging::select_package(&m, platform).ok().cloned()),
        _ => None,
    };
    Ok(match signed {
        Some(p) => KeptBinary { path, sha256: p.sha256, size: p.size, signed: true },
        None => KeptBinary { path, sha256: info.sha256, size: info.size, signed: false },
    })
}

/// Every kept version, newest first.
pub fn kept_versions(layout: &Layout, exe_name: &std::ffi::OsStr) -> Vec<KeptVersion> {
    let Ok(entries) = fs::read_dir(layout.versions()) else { return Vec::new() };
    let mut kept: Vec<KeptVersion> = entries
        .flatten()
        .filter_map(|e| e.file_name().to_str().map(str::to_string))
        .filter_map(|name| kept_version(layout, &name))
        .filter(|k| version_dir(layout, &k.version).is_some_and(|d| d.join(exe_name).is_file()))
        .collect();
    kept.sort_by(|a, b| b.kept_at.cmp(&a.kept_at).then_with(|| b.version.cmp(&a.version)));
    kept
}

/// Keeps the newest `keep` versions (never `current`) and deletes the others with their backups,
/// then backups no kept version or plan refers to; of the manual backups the newest `keep` stay.
pub fn prune(layout: &Layout, keep: usize, current: &str, exe_name: &std::ffi::OsStr) {
    let kept: Vec<KeptVersion> = kept_versions(layout, exe_name).into_iter().filter(|k| k.version != current).collect();
    for old in kept.iter().skip(keep.max(1)) {
        if let Some(dir) = version_dir(layout, &old.version)
            && let Err(e) = fs::remove_dir_all(&dir)
        {
            tracing::warn!("removing the kept version {} failed: {e}", old.version);
        }
    }
    let mut referenced: Vec<String> = kept.iter().take(keep.max(1)).filter_map(|k| k.backup.clone()).collect();
    if let Some(plan) = read_plan(layout) {
        referenced.extend(plan.backup);
    }
    referenced.extend(
        list_backups(layout)
            .into_iter()
            .filter(|b| b.meta.kind == BackupKind::Manual)
            .take(keep.max(1))
            .map(|b| b.file),
    );
    let Ok(entries) = fs::read_dir(layout.backups()) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if path.extension().is_some_and(|e| e == "json") {
            // A record goes with its backup; one without a backup is left over.
            if !path.with_extension("").exists() {
                let _ = fs::remove_file(&path);
            }
            continue;
        }
        if !referenced.contains(&name) {
            remove_backup(&path);
        }
    }
}

/// What a switch needs.
pub struct Switch {
    pub kind: PlanKind,
    pub from: String,
    pub to: String,
    /// The running binary, replaced.
    pub exe: PathBuf,
    /// The running binary, opened for keeping it.
    pub exe_file: fs::File,
    /// The signed manifest and signature of `to` (an update), recorded with its version.
    pub release: Option<(Vec<u8>, Vec<u8>)>,
    /// The file name of the backup just taken.
    pub backup: Option<String>,
    pub database: Option<PathBuf>,
    /// `schema_version` now (the `from` version's).
    pub schema: i64,
    pub health_timeout_secs: u64,
    pub actor: Option<String>,
    pub now: i64,
    /// `online`, `offline` or `kept`.
    pub source_kind: String,
    pub scheduled: bool,
}

/// Keeps the running binary, records the release, writes the plan, then moves the checked copy
/// `placed` into place. The plan comes first: a start that finds it with the old binary still in
/// place sets it aside, while the new binary always finds its plan.
pub fn prepare_update(layout: &Layout, s: Switch, placed: PlacedBinary) -> Result<Plan, UpdateError> {
    let exe = s.exe.clone();
    let plan = record_switch(layout, s)?;
    if let Err(e) = placed.commit(&exe) {
        remove_plan(layout);
        return Err(UpdateError::InstallFailed(e.to_string()));
    }
    Ok(plan)
}

/// Everything of `prepare_update` but the last step: the kept binary, the release record and the
/// plan are written. The caller keeps the checked copy and commits it (the command line does that
/// with other rights, and drops it with them when this fails); if the commit fails, it removes
/// the plan.
pub fn record_switch(layout: &Layout, s: Switch) -> Result<Plan, UpdateError> {
    let failed = |e: io::Error| UpdateError::InstallFailed(e.to_string());
    let kept =
        keep_version_from(layout, s.exe_file, &s.exe, &s.from, s.schema, s.backup.clone(), s.now).map_err(failed)?;
    if let Some((manifest, signature)) = &s.release {
        record_release(layout, &s.to, manifest, signature).map_err(failed)?;
    }
    let plan = Plan {
        format: PLAN_FORMAT,
        kind: s.kind,
        from: s.from,
        to: s.to,
        exe: s.exe.clone(),
        previous_sha256: kept.sha256,
        previous_size: kept.size,
        backup: s.backup,
        database: s.database,
        schema: s.schema,
        migrated: false,
        state: PlanState::Swapped,
        created_at: s.now,
        health_timeout_secs: s.health_timeout_secs,
        actor: s.actor,
        error: None,
        source: s.source_kind,
        scheduled: s.scheduled,
        recorded: false,
    };
    write_plan(layout, &plan).map_err(failed)?;
    Ok(plan)
}

// Returns from a failed switch: the database backup (SQLite) and the previous binary go back,
/// the binary only after its copy matched the hash recorded when it was kept. Runs at a start,
/// before the database opens.
pub fn roll_back(layout: &Layout, plan: &Plan) -> Result<(), String> {
    let previous = kept_binary(layout, &plan.from, &plan.exe).ok_or("the plan names no kept version")?;
    let placed = place_binary(&previous, &plan.exe, &plan.previous_sha256, plan.previous_size)
        .map_err(|e| format!("the kept binary of {} does not match its recorded hash: {e}", plan.from))?;
    if let (Some(name), Some(database)) = (&plan.backup, &plan.database) {
        let backup = backup_path(layout, name).ok_or_else(|| format!("the backup {name} is gone"))?;
        restore_database(&backup, database).map_err(|e| format!("restoring the database: {e}"))?;
    }
    placed.commit(&plan.exe).map_err(|e| format!("putting the binary back: {e}"))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Installed,
    RolledBack,
    /// Refused or failed before anything changed (a bad signature, a failed backup).
    Aborted,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub version: String,
    pub from: Option<String>,
    pub at: i64,
    pub kind: PlanKind,
    pub outcome: Outcome,
    /// Why Kalzit returned or stopped (English, from the log).
    pub reason: Option<String>,
    /// For an aborted step: its reason code, which the UI translates.
    #[serde(default)]
    pub reason_code: Option<String>,
    /// `online`, `offline` or `kept`.
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub scheduled: bool,
    /// The user who started it; `None` for Kalzit itself.
    #[serde(default)]
    pub actor: Option<String>,
    /// From the start of the switch to its end.
    #[serde(default)]
    pub duration_ms: Option<i64>,
}

pub fn history(layout: &Layout) -> Vec<HistoryEntry> {
    read_json(&layout.history_file()).unwrap_or_default()
}

pub fn push_history(layout: &Layout, entry: HistoryEntry) {
    let mut entries = history(layout);
    entries.insert(0, entry);
    entries.truncate(MAX_HISTORY);
    if let Err(e) = write_json(&layout.history_file(), &entries) {
        tracing::warn!("saving the update history failed: {e}");
    }
}

/// The history entry of a return the plan describes.
pub fn returned_entry(plan: &Plan, now: i64) -> HistoryEntry {
    HistoryEntry {
        version: plan.to.clone(),
        from: Some(plan.from.clone()),
        at: now,
        kind: plan.kind,
        outcome: Outcome::RolledBack,
        reason: plan.error.clone(),
        reason_code: None,
        source: Some(plan.source.clone()),
        scheduled: plan.scheduled,
        actor: plan.actor.clone(),
        duration_ms: Some((now - plan.created_at).max(0)),
    }
}

/// SHA-256 (hex) and size of a file (tests and status).
pub fn hash_file(path: &Path) -> io::Result<(String, u64)> {
    hash_reader(&mut fs::File::open(path)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_binary(path: &Path, content: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn sha(content: &str) -> String {
        signing::sha256_hex(content.as_bytes())
    }

    fn switch(
        exe: &Path,
        source: &Path,
        content: &str,
        backup: Option<String>,
        database: Option<PathBuf>,
    ) -> (Switch, PlacedBinary) {
        let placed = place_binary(source, exe, &sha(content), content.len() as u64).unwrap();
        let s = Switch {
            kind: PlanKind::Update,
            from: "1.0.0".into(),
            to: "1.1.0".into(),
            exe: exe.to_path_buf(),
            exe_file: fs::File::open(exe).unwrap(),
            release: Some((b"{}".to_vec(), b"{}".to_vec())),
            backup,
            database,
            schema: 9,
            health_timeout_secs: 60,
            actor: Some("u1".into()),
            now: 1000,
            source_kind: "online".into(),
            scheduled: false,
        };
        (s, placed)
    }

    fn update(layout: &Layout, (s, placed): (Switch, PlacedBinary)) -> Plan {
        prepare_update(layout, s, placed).unwrap()
    }

    #[test]
    fn an_update_keeps_the_old_binary_writes_the_plan_and_swaps() {
        let dir = tempfile::tempdir().unwrap();
        let layout = Layout::new(&dir.path().join("data"));
        let exe = dir.path().join("bin").join("kalzit");
        let new = dir.path().join("new-kalzit");
        fake_binary(&exe, "old");
        fake_binary(&new, "new");
        let plan = update(&layout, switch(&exe, &new, "new", None, None));
        assert_eq!(fs::read_to_string(&exe).unwrap(), "new");
        let previous = kept_binary(&layout, "1.0.0", &exe).unwrap();
        assert_eq!(fs::read_to_string(&previous).unwrap(), "old");
        assert_eq!((plan.previous_sha256.as_str(), plan.previous_size), (sha("old").as_str(), 3));
        assert_eq!(read_plan(&layout).unwrap(), plan);
        assert_eq!(plan.state, PlanState::Swapped);
        assert_eq!(kept_version(&layout, "1.0.0").unwrap().schema, 9);
        assert!(layout.versions().join("1.1.0").join(MANIFEST_RECORD).is_file(), "the release is recorded");
        clean_leftovers(&exe);
        let names: Vec<String> = fs::read_dir(exe.parent().unwrap())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into())
            .collect();
        assert_eq!(names, ["kalzit"], "no copies are left next to the binary");
    }

    #[test]
    fn a_copy_that_does_not_match_never_reaches_the_binary() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("bin").join("kalzit");
        let new = dir.path().join("new-kalzit");
        fake_binary(&exe, "old");
        fake_binary(&new, "evil");
        let e = place_binary(&new, &exe, &sha("new"), 4).unwrap_err();
        assert!(matches!(e, UpdateError::HashMismatch), "{e}");
        let e = place_binary(&new, &exe, &sha("evil"), 3).unwrap_err();
        assert!(matches!(e, UpdateError::SizeMismatch), "{e}");
        assert_eq!(fs::read_to_string(&exe).unwrap(), "old");
        let names: Vec<String> = fs::read_dir(exe.parent().unwrap())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into())
            .collect();
        assert_eq!(names, ["kalzit"], "a refused copy is removed");
    }

    #[test]
    fn the_checked_copy_is_what_goes_in_place_even_if_the_source_changes() {
        // Swapping the source after the copy was checked changes nothing: only the copy moves.
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("bin").join("kalzit");
        let new = dir.path().join("staged");
        fake_binary(&exe, "old");
        fake_binary(&new, "signed");
        let placed = place_binary(&new, &exe, &sha("signed"), 6).unwrap();
        fs::write(&new, "swapped").unwrap();
        placed.commit(&exe).unwrap();
        assert_eq!(fs::read_to_string(&exe).unwrap(), "signed");
    }

    #[test]
    fn a_return_restores_the_database_and_the_previous_binary_after_checking_it() {
        let dir = tempfile::tempdir().unwrap();
        let layout = Layout::new(&dir.path().join("data"));
        let exe = dir.path().join("bin").join("kalzit");
        let new = dir.path().join("new-kalzit");
        let database = dir.path().join("data").join("kalzit.db");
        let backup = layout.backups().join("kalzit-1.0.0-1.db");
        fake_binary(&exe, "old");
        fake_binary(&new, "new");
        fake_binary(&database, "migrated by 1.1.0");
        fake_binary(&database.with_file_name("kalzit.db-wal"), "wal of 1.1.0");
        fake_binary(&backup, "data of 1.0.0");
        let s = switch(&exe, &new, "new", Some("kalzit-1.0.0-1.db".into()), Some(database.clone()));
        let plan = update(&layout, s);
        roll_back(&layout, &plan).unwrap();
        assert_eq!(fs::read_to_string(&exe).unwrap(), "old");
        assert_eq!(fs::read_to_string(&database).unwrap(), "data of 1.0.0");
        assert!(!database.with_file_name("kalzit.db-wal").exists(), "the new version's WAL must not be replayed");
        assert!(backup.is_file(), "the backup stays for a later look");
    }

    #[test]
    fn a_changed_kept_binary_is_not_put_back() {
        let dir = tempfile::tempdir().unwrap();
        let layout = Layout::new(&dir.path().join("data"));
        let exe = dir.path().join("bin").join("kalzit");
        let new = dir.path().join("new-kalzit");
        fake_binary(&exe, "old");
        fake_binary(&new, "new");
        let plan = update(&layout, switch(&exe, &new, "new", None, None));
        fs::write(kept_binary(&layout, "1.0.0", &exe).unwrap(), "planted").unwrap();
        assert!(roll_back(&layout, &plan).is_err());
        assert_eq!(fs::read_to_string(&exe).unwrap(), "new");
    }

    #[test]
    fn backups_are_found_only_by_plain_names_in_their_folder() {
        let dir = tempfile::tempdir().unwrap();
        let layout = Layout::new(dir.path());
        fake_binary(&layout.backups().join("kalzit-1.0.0-1.db"), "b");
        fake_binary(&dir.path().join("kalzit.db"), "live");
        assert!(backup_path(&layout, "kalzit-1.0.0-1.db").is_some());
        for bad in ["../kalzit.db", "/etc/passwd", "..", "kalzit-1.0.0-1.db/x", ".hidden.db", "missing.db"] {
            assert!(backup_path(&layout, bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn plans_of_another_format_or_unreadable_ones_are_errors() {
        let dir = tempfile::tempdir().unwrap();
        let layout = Layout::new(dir.path());
        assert_eq!(read_plan_checked(&layout), Ok(None));
        fs::create_dir_all(layout.root()).unwrap();
        fs::write(layout.plan_file(), "{ broken").unwrap();
        assert!(read_plan_checked(&layout).is_err());
        fs::write(layout.plan_file(), r#"{"format": 1, "kind": "update"}"#).unwrap();
        assert!(read_plan_checked(&layout).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn the_new_binary_keeps_the_old_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("kalzit");
        let new = dir.path().join("download");
        fake_binary(&exe, "old");
        fake_binary(&new, "new");
        fs::set_permissions(&exe, fs::Permissions::from_mode(0o750)).unwrap();
        fs::set_permissions(&new, fs::Permissions::from_mode(0o600)).unwrap();
        place_binary(&new, &exe, &sha("new"), 3).unwrap().commit(&exe).unwrap();
        assert_eq!(fs::metadata(&exe).unwrap().permissions().mode() & 0o777, 0o750);
    }

    #[test]
    fn pruning_keeps_the_newest_versions_and_their_backups() {
        let dir = tempfile::tempdir().unwrap();
        let layout = Layout::new(&dir.path().join("data"));
        let exe = dir.path().join("kalzit");
        fake_binary(&exe, "bin");
        let backups = layout.backups();
        for (i, v) in ["1.0.0", "1.1.0", "1.2.0", "1.3.0"].iter().enumerate() {
            let name = format!("kalzit-{v}.db");
            fake_binary(&backups.join(&name), v);
            keep_version(&layout, &exe, v, i as i64, Some(name), i as i64).unwrap();
        }
        fake_binary(&backups.join("orphan.db"), "x");
        prune(&layout, 2, "9.9.9", exe.file_name().unwrap());
        let left: Vec<String> =
            kept_versions(&layout, exe.file_name().unwrap()).into_iter().map(|k| k.version).collect();
        assert_eq!(left, ["1.3.0", "1.2.0"]);
        let mut files: Vec<String> =
            fs::read_dir(&backups).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into()).collect();
        files.sort();
        assert_eq!(files, ["kalzit-1.2.0.db", "kalzit-1.3.0.db"]);
    }

    #[test]
    fn version_folders_take_only_versions() {
        let dir = tempfile::tempdir().unwrap();
        let layout = Layout::new(dir.path());
        assert!(version_dir(&layout, "../../etc").is_none());
        assert!(version_dir(&layout, "1.2.3-rc.1").is_some());
        assert!(kept_version(&layout, "..").is_none());
    }

    #[test]
    fn history_is_newest_first_and_bounded() {
        let dir = tempfile::tempdir().unwrap();
        let layout = Layout::new(dir.path());
        for i in 0..60 {
            push_history(
                &layout,
                HistoryEntry {
                    version: format!("1.{i}.0"),
                    from: None,
                    at: i,
                    kind: PlanKind::Update,
                    outcome: Outcome::Installed,
                    reason: None,
                    reason_code: None,
                    source: None,
                    scheduled: false,
                    actor: None,
                    duration_ms: None,
                },
            );
        }
        let entries = history(&layout);
        assert_eq!(entries.len(), MAX_HISTORY);
        assert_eq!(entries[0].version, "1.59.0");
    }

    #[tokio::test]
    async fn the_sqlite_backup_is_a_consistent_private_copy() {
        let dir = tempfile::tempdir().unwrap();
        let url = crate::config::sqlite_url(&dir.path().join("kalzit.db"));
        let pool = crate::db::connect(&url, 2).await.unwrap();
        sqlx::query("INSERT INTO server_settings (key, value, version, updated_at) VALUES ('x', '1', 1, 0)")
            .execute(&pool)
            .await
            .unwrap();
        let layout = Layout::new(dir.path());
        let version = semver::Version::parse("1.0.0").unwrap();
        let name = backup_database(&pool, &url, &layout, &version, 5, BackupKind::Switch, None).await.unwrap().unwrap();
        let backup = backup_path(&layout, &name).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(&backup).unwrap().permissions().mode() & 0o777, 0o600);
        }
        assert!(schema_version(&pool).await.unwrap() > 0);
        pool.close().await;
        let copy = crate::db::connect(&crate::config::sqlite_url(&backup), 1).await.unwrap();
        let (n,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM server_settings WHERE key = 'x'").fetch_one(&copy).await.unwrap();
        assert_eq!(n, 1);
        copy.close().await;
        let none = backup_database(&pool, "postgres://h/db", &layout, &version, 6, BackupKind::Manual, None).await;
        assert!(none.unwrap().is_none());
    }

    /// A database with one committed row in the file and a later one only in its WAL, as a power
    /// cut leaves it.
    async fn database_with_a_wal(dir: &Path) -> PathBuf {
        database_with_changes(dir, &["in the WAL"]).await
    }

    /// Each of the `changes` is a commit of its own in the WAL.
    async fn database_with_changes(dir: &Path, changes: &[&'static str]) -> PathBuf {
        use sqlx::{ConnectOptions, Connection};
        let live = dir.join("live");
        fs::create_dir_all(&live).unwrap();
        let file = live.join("kalzit.db");
        let mut db = sqlx::sqlite::SqliteConnectOptions::new()
            .filename(&file)
            .create_if_missing(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
            .connect()
            .await
            .unwrap();
        for sql in [
            "PRAGMA wal_autocheckpoint = 0",
            "CREATE TABLE t (name TEXT)",
            "INSERT INTO t VALUES ('in the file')",
            "PRAGMA wal_checkpoint(TRUNCATE)",
        ] {
            sqlx::query(sql).execute(&mut db).await.unwrap();
        }
        for change in changes {
            sqlx::query("INSERT INTO t VALUES ($1)").bind(*change).execute(&mut db).await.unwrap();
        }
        let database = dir.join("kalzit.db");
        for suffix in ["", "-wal"] {
            fs::copy(live.join(format!("kalzit.db{suffix}")), dir.join(format!("kalzit.db{suffix}"))).unwrap();
        }
        fs::write(dir.join("kalzit.db-shm"), "stale").unwrap();
        db.close().await.unwrap();
        database
    }

    async fn names_in(database: &Path) -> Vec<String> {
        use sqlx::{ConnectOptions, Connection};
        let mut db = sqlx::sqlite::SqliteConnectOptions::new().filename(database).connect().await.unwrap();
        let (check,): (String,) = sqlx::query_as("PRAGMA integrity_check").fetch_one(&mut db).await.unwrap();
        assert_eq!(check, "ok");
        let rows: Vec<(String,)> =
            sqlx::query_as("SELECT name FROM t ORDER BY rowid").fetch_all(&mut db).await.unwrap();
        db.close().await.unwrap();
        rows.into_iter().map(|(name,)| name).collect()
    }

    async fn backup_of_another_database(dir: &Path) -> PathBuf {
        use sqlx::{ConnectOptions, Connection};
        let backup = dir.join("backup.db");
        let mut db = sqlx::sqlite::SqliteConnectOptions::new()
            .filename(&backup)
            .create_if_missing(true)
            .connect()
            .await
            .unwrap();
        for sql in ["CREATE TABLE t (name TEXT)", "INSERT INTO t VALUES ('from the backup')"] {
            sqlx::query(sql).execute(&mut db).await.unwrap();
        }
        db.close().await.unwrap();
        backup
    }

    /// Runs a restore that ends without any clean-up after `steps` steps; false when it had fewer.
    fn cut_off(backup: &Path, database: &Path, steps: usize) -> bool {
        let mut done = 0;
        let run = std::panic::AssertUnwindSafe(|| {
            restore_with(backup, database, &mut || {
                done += 1;
                if done == steps {
                    std::panic::resume_unwind(Box::new("cut off"));
                }
            })
        });
        match std::panic::catch_unwind(run) {
            Ok(restored) => {
                restored.unwrap();
                false
            }
            Err(_) => true,
        }
    }

    #[tokio::test]
    async fn a_kept_database_has_every_change() {
        let dir = tempfile::tempdir().unwrap();
        let database = database_with_a_wal(dir.path()).await;
        let named = |name: &str| dir.path().join(name);
        let live = fs::read(&database).unwrap();
        // A cut left half a copy: it does not have the name of a finished one.
        fs::write(named("kalzit.db.before-restore.part"), &live[..live.len() / 2]).unwrap();
        fs::write(named("kalzit.db.before-restore.part-wal"), "half").unwrap();
        let kept = keep_database(&database, 7).await.unwrap();
        assert_eq!(kept, [named("kalzit.db.before-restore-7")]);
        assert_eq!(beside_the_database(dir.path()), ["kalzit.db.before-restore-7"], "one file, nothing half");
        assert!(keep_database(&database, 7).await.is_err(), "written over an earlier one");
        assert_eq!(names_in(&kept[0]).await, ["in the file", "in the WAL"]);
        assert_eq!(fs::read(&database).unwrap(), live, "the database itself stays as it is");
        assert!(size(&named("kalzit.db-wal")).unwrap() > 0);

        // One SQLite cannot read is kept as it is, with its WAL.
        let damaged = named("damaged.db");
        fs::write(&damaged, "no database").unwrap();
        fs::write(named("damaged.db-wal"), "no WAL").unwrap();
        let kept = keep_database(&damaged, 7).await.unwrap();
        assert_eq!(kept, [named("damaged.db.before-restore-7"), named("damaged.db.before-restore-7-wal")]);
        assert_eq!(fs::read(&kept[0]).unwrap(), b"no database");
        assert_eq!(fs::read(&kept[1]).unwrap(), b"no WAL");

        // SQLite takes a WAL with a damaged start for an empty one: the file is whole without its
        // changes, and the WAL is kept under a name of its own.
        let unread = tempfile::tempdir().unwrap();
        let other = database_with_a_wal(unread.path()).await;
        let mut wal = fs::read(unread.path().join("kalzit.db-wal")).unwrap();
        wal[0] ^= 0xff;
        fs::write(unread.path().join("kalzit.db-wal"), &wal).unwrap();
        let kept = keep_database(&other, 7).await.unwrap();
        let name = |end: &str| unread.path().join(format!("kalzit.db.before-restore-7{end}"));
        assert_eq!(kept, [name(""), name(".unread-wal")]);
        assert_eq!(names_in(&kept[0]).await, ["in the file"]);
        assert_eq!(fs::read(&kept[1]).unwrap(), wal);
        // One with nothing but its start holds no changes.
        fs::write(unread.path().join("kalzit.db-wal"), &wal[..32]).unwrap();
        assert_eq!(keep_database(&other, 8).await.unwrap().len(), 1);

        // Behind a damaged frame SQLite reads no more, without an error: what it reads is in the
        // file, and the WAL with the rest is kept.
        let partly = tempfile::tempdir().unwrap();
        let other = database_with_changes(partly.path(), &["one", "two", "three"]).await;
        let wal_file = partly.path().join("kalzit.db-wal");
        let good = fs::read(&wal_file).unwrap();
        let page = u32::from_be_bytes(good[8..12].try_into().unwrap()) as usize;
        let frame = 24 + page;
        let frames = (good.len() - 32) / frame;
        assert_eq!((frames % 3, (good.len() - 32) % frame), (0, 0), "the same pages for each change");
        let mut wal = good.clone();
        wal[32 + frames / 3 * frame + 24 + page - 1] ^= 0xff;
        fs::write(&wal_file, &wal).unwrap();
        let kept = keep_database(&other, 7).await.unwrap();
        let name = |end: &str| partly.path().join(format!("kalzit.db.before-restore-7{end}"));
        assert_eq!(kept, [name(""), name(".unread-wal")]);
        assert_eq!(names_in(&kept[0]).await, ["in the file", "one"]);
        assert_eq!(fs::read(&kept[1]).unwrap(), wal);
        // Left over from an earlier round of the WAL, or of a change that never ended: nothing is
        // missing without them.
        let last = &good[good.len() - frame..];
        for (time, at, value) in [(8, 8..9, [last[8] ^ 0xff].as_slice()), (9, 4..8, [0; 4].as_slice())] {
            let mut left = last.to_vec();
            left[at].copy_from_slice(value);
            fs::write(&wal_file, [good.as_slice(), &left].concat()).unwrap();
            let kept = keep_database(&other, time).await.unwrap();
            assert_eq!(kept.len(), 1, "{kept:?}");
            assert_eq!(names_in(&kept[0]).await, ["in the file", "one", "two", "three"]);
        }

        // It is not certain which database is in place: the changes set aside are kept as well.
        let backup = backup_of_another_database(dir.path()).await;
        let wal = fs::read(named("kalzit.db-wal")).unwrap();
        assert!(cut_off(&backup, &database, 4));
        fs::write(&database, "a third file").unwrap();
        let kept = keep_database(&database, 8).await.unwrap();
        assert_eq!(kept, [named("kalzit.db.before-restore-8"), named("kalzit.db.before-restore-8.changes-1")]);
        assert_eq!(fs::read(&kept[0]).unwrap(), b"a third file");
        assert_eq!(fs::read(&kept[1]).unwrap(), wal);
        restore_database(&backup, &database).unwrap();
        assert!(kept.iter().all(|path| path.exists()));

        assert!(keep_database(&named("none.db"), 9).await.unwrap().is_empty());
    }

    fn beside_the_database(dir: &Path) -> Vec<String> {
        let mut names = left_over(dir);
        names.retain(|n| n.starts_with("kalzit.db."));
        names
    }

    fn left_over(dir: &Path) -> Vec<String> {
        let names = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap());
        let mut names: Vec<String> = names.filter(|n| n.contains("restor")).collect();
        names.sort();
        names
    }

    /// Wherever a restore is cut off, the next start has the old database with everything in it, or
    /// the restored one.
    #[tokio::test]
    async fn a_restore_cut_off_at_any_step_loses_nothing() {
        let (mut old, mut new) = (0, 0);
        for steps in 1.. {
            let dir = tempfile::tempdir().unwrap();
            let database = database_with_a_wal(dir.path()).await;
            let backup = backup_of_another_database(dir.path()).await;
            if !cut_off(&backup, &database, steps) {
                break;
            }
            settle_restore(&database).unwrap();
            assert!(left_over(dir.path()).is_empty(), "after step {steps}: {:?}", left_over(dir.path()));
            let names = names_in(&database).await;
            if names == ["from the backup"] {
                new += 1;
            } else {
                assert_eq!(names, ["in the file", "in the WAL"], "after step {steps}");
                assert_eq!(new, 0, "step {steps} went back");
                old += 1;
            }
            // The restore can run again.
            restore_database(&backup, &database).unwrap();
            assert_eq!(names_in(&database).await, ["from the backup"]);
        }
        assert_eq!((old, new), (4, 2));
    }

    /// The restore that follows one that was cut off settles it first.
    #[tokio::test]
    async fn a_second_restore_keeps_the_old_wal_until_its_own_backup_is_in_place() {
        let dir = tempfile::tempdir().unwrap();
        let database = database_with_a_wal(dir.path()).await;
        let backup = backup_of_another_database(dir.path()).await;
        for steps in [4, 1, 3, 2, 4] {
            assert!(cut_off(&backup, &database, steps));
        }
        settle_restore(&database).unwrap();
        assert_eq!(names_in(&database).await, ["in the file", "in the WAL"]);
    }

    /// The set-aside WAL belongs to one file only: on any other it would destroy it, and without it
    /// changes may be missing. So nothing opens until a person decides.
    #[tokio::test]
    async fn a_database_put_there_after_the_cut_stops_the_start_and_keeps_everything() {
        let dir = tempfile::tempdir().unwrap();
        let database = database_with_a_wal(dir.path()).await;
        let backup = backup_of_another_database(dir.path()).await;
        assert!(cut_off(&backup, &database, 4));
        fs::write(&database, "a third file").unwrap();
        let before = left_over(dir.path());
        assert_eq!(
            before,
            [
                "kalzit.db-shm.before-restore",
                "kalzit.db-wal.before-restore",
                "kalzit.db.restore",
                "kalzit.db.restoring"
            ]
        );
        for _ in 0..2 {
            let error = settle_restore(&database).unwrap_err().to_string();
            for part in ["kalzit.db-wal.before-restore", "kalzit.db.restoring", "`kalzit backup restore <file> --yes`"]
            {
                assert!(error.contains(part), "{part} is not in: {error}");
            }
            assert_eq!(left_over(dir.path()), before);
            assert_eq!(fs::read(&database).unwrap(), b"a third file");
        }
        let url = crate::config::sqlite_url(&database);
        assert!(crate::db::connect(&url, 1).await.is_err(), "the server does not open it");

        // Nor does a restore that is cut off in turn make it certain, and it removes nothing.
        let wal = fs::read(dir.path().join("kalzit.db-wal.before-restore")).unwrap();
        for steps in 1..=4 {
            assert!(cut_off(&backup, &database, steps));
            settle_restore(&database).unwrap_err();
            assert_eq!(left_over(dir.path()), before, "after step {steps}");
            assert_eq!(fs::read(dir.path().join("kalzit.db-wal.before-restore")).unwrap(), wal);
        }
        // Nor one that fails.
        restore_database(&dir.path().join("no-such-backup.db"), &database).unwrap_err();
        assert_eq!(left_over(dir.path()), before);

        // The restore run again ends it, also when it is cut off once its backup is in place.
        assert!(cut_off(&backup, &database, 5));
        settle_restore(&database).unwrap();
        assert_eq!(names_in(&database).await, ["from the backup"]);
        assert!(left_over(dir.path()).is_empty(), "{:?}", left_over(dir.path()));
    }

    /// A folder copied without the set-aside WAL: the old database is there, its latest changes are
    /// not. That is said, not passed over, whether the backup's copy came along or not.
    #[tokio::test]
    async fn a_copy_without_the_set_aside_wal_does_not_start_silently() {
        for missing in [&["kalzit.db-wal.before-restore"][..], &["kalzit.db-wal.before-restore", "kalzit.db.restore"]] {
            let dir = tempfile::tempdir().unwrap();
            let database = database_with_a_wal(dir.path()).await;
            let backup = backup_of_another_database(dir.path()).await;
            assert!(cut_off(&backup, &database, 4));
            for name in missing {
                fs::remove_file(dir.path().join(name)).unwrap();
            }
            let before = left_over(dir.path());
            for _ in 0..2 {
                let error = settle_restore(&database).unwrap_err().to_string();
                assert!(error.contains("kalzit.db-wal.before-restore, which is missing"), "{error}");
                assert_eq!(left_over(dir.path()), before, "without {missing:?}");
            }
            // The two ways out the message names.
            let marker = dir.path().join("kalzit.db.restoring");
            let kept = fs::read(&marker).unwrap();
            fs::remove_file(&marker).unwrap();
            settle_restore(&database).unwrap();
            fs::write(&marker, kept).unwrap();
            restore_database(&backup, &database).unwrap();
            assert_eq!(names_in(&database).await, ["from the backup"]);
            assert!(left_over(dir.path()).is_empty(), "{:?}", left_over(dir.path()));
        }
    }

    /// A folder that was copied has new file times; the old database is still known.
    #[tokio::test]
    async fn the_old_database_is_known_by_its_content_when_its_time_changed() {
        let dir = tempfile::tempdir().unwrap();
        let database = database_with_a_wal(dir.path()).await;
        let backup = backup_of_another_database(dir.path()).await;
        assert!(cut_off(&backup, &database, 4));
        let other_time = std::time::SystemTime::now() + std::time::Duration::from_secs(3600);
        set_time(&database, other_time);
        settle_restore(&database).unwrap();
        assert_eq!(names_in(&database).await, ["in the file", "in the WAL"]);
        assert!(left_over(dir.path()).is_empty(), "{:?}", left_over(dir.path()));
    }

    /// The restored database never gets the old WAL, not even with the size and time of the old one.
    #[tokio::test]
    async fn the_restored_database_is_known_by_its_content_when_size_and_time_are_the_same() {
        let dir = tempfile::tempdir().unwrap();
        let database = database_with_a_wal(dir.path()).await;
        let backup = backup_of_another_database(dir.path()).await;
        let old = fs::metadata(&database).unwrap();
        assert!(cut_off(&backup, &database, 5));
        set_time(&database, old.modified().unwrap());
        let new = fs::metadata(&database).unwrap();
        assert_eq!((new.len(), new.modified().unwrap()), (old.len(), old.modified().unwrap()));
        settle_restore(&database).unwrap();
        assert_eq!(names_in(&database).await, ["from the backup"]);
        assert!(left_over(dir.path()).is_empty(), "{:?}", left_over(dir.path()));
    }

    /// A backup with the very content of the old file: only the copy tells whether the rename was
    /// still to come.
    #[tokio::test]
    async fn a_backup_equal_to_the_old_file_is_told_by_the_copy() {
        for (steps, expected) in [(4, &["in the file", "in the WAL"][..]), (5, &["in the file"][..])] {
            let dir = tempfile::tempdir().unwrap();
            let database = database_with_a_wal(dir.path()).await;
            let backup = dir.path().join("backup.db");
            fs::copy(&database, &backup).unwrap();
            assert!(cut_off(&backup, &database, steps));
            settle_restore(&database).unwrap();
            assert_eq!(names_in(&database).await, expected, "after step {steps}");
        }
    }

    /// Once the WAL is where it belongs, a left-over file that cannot be removed stops nothing: a
    /// folder with something in it stands for one here.
    #[tokio::test]
    async fn a_leftover_that_cannot_be_removed_does_not_stop_a_start() {
        for (steps, name, expected) in [
            (4, "kalzit.db.restore", &["in the file", "in the WAL"][..]),
            (4, "kalzit.db-shm.before-restore", &["in the file", "in the WAL"][..]),
            (5, "kalzit.db-shm.before-restore", &["from the backup"][..]),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let database = database_with_a_wal(dir.path()).await;
            let backup = backup_of_another_database(dir.path()).await;
            assert!(cut_off(&backup, &database, steps));
            let stuck = dir.path().join(name);
            let _ = fs::remove_file(&stuck);
            fs::create_dir(&stuck).unwrap();
            fs::write(stuck.join("x"), "").unwrap();
            settle_restore(&database).unwrap_or_else(|e| panic!("{name} after step {steps}: {e}"));
            assert_eq!(names_in(&database).await, expected, "{name} after step {steps}");
            assert_eq!(left_over(dir.path()), [name]);
            // The next restore uses other names.
            restore_database(&backup, &database).unwrap();
            assert_eq!(names_in(&database).await, ["from the backup"]);
            assert_eq!(left_over(dir.path()), [name]);
        }
    }

    fn set_time(file: &Path, time: std::time::SystemTime) {
        fs::File::options().write(true).open(file).unwrap().set_modified(time).unwrap();
    }

    /// The server settles before it opens its database.
    #[tokio::test]
    async fn opening_the_database_ends_a_restore_that_was_cut_off() {
        let dir = tempfile::tempdir().unwrap();
        let database = dir.path().join("kalzit.db");
        let url = crate::config::sqlite_url(&database);
        let live = dir.path().join("live");
        fs::create_dir_all(&live).unwrap();
        let running = crate::db::connect(&crate::config::sqlite_url(&live.join("kalzit.db")), 1).await.unwrap();
        sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)").execute(&running).await.unwrap();
        sqlx::query("INSERT INTO server_settings (key, value, version, updated_at) VALUES ('x', '1', 1, 0)")
            .execute(&running)
            .await
            .unwrap();
        for suffix in ["", "-wal"] {
            fs::copy(live.join(format!("kalzit.db{suffix}")), dir.path().join(format!("kalzit.db{suffix}"))).unwrap();
        }
        running.close().await;
        let backup = backup_of_another_database(dir.path()).await;
        assert!(cut_off(&backup, &database, 4));
        let pool = crate::db::connect(&url, 1).await.unwrap();
        let (n,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM server_settings WHERE key = 'x'").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 1, "the last change was only in the WAL");
        pool.close().await;
    }
}
