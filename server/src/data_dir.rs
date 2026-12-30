//! The data directory: `kalzit.db` with its `-wal` and `-shm` files, `setup-token.txt` on the
//! first start and the fallback secrets key file. Checked at start, before the database opens.
//!
//! A missing directory is created private: on Unix with mode 0700, on Windows atomically with a
//! protected ACL for SYSTEM, the Administrators group and the account Kalzit runs as (the owner).
//! An existing directory is refused when someone else owns it or may read or write in it: it
//! holds password hashes and sessions.

use std::path::Path;

use anyhow::{Context, Result, bail};

/// Creates `dir` if it is missing and checks that it is private and writable.
pub fn prepare(dir: &Path) -> Result<()> {
    #[cfg(windows)]
    let config_folder = crate::config::program_data_folder();
    #[cfg(not(windows))]
    let config_folder: Option<std::path::PathBuf> = None;
    prepare_with(dir, config_folder.as_deref())
}

/// `config_folder` is `%ProgramData%\Kalzit` on Windows: created with its own ACL when it is a
/// missing parent of `dir`.
fn prepare_with(dir: &Path, config_folder: Option<&Path>) -> Result<()> {
    create(dir, config_folder, None).map_err(|e| {
        let hint = creation_hint(dir, &e);
        anyhow::Error::new(e).context(format!("creating the data directory {}{hint}", dir.display()))
    })?;
    let meta = std::fs::metadata(dir).with_context(|| format!("reading the data directory {}", dir.display()))?;
    if !meta.is_dir() {
        bail!("the data directory {} is not a directory", dir.display());
    }
    #[cfg(windows)]
    {
        // `%ProgramData%\Kalzit` decides over the data inside it, whether a `kalzit.toml` exists
        // or not: someone who may write it could swap the data directory.
        if let Some(folder) = config_folder
            && is_within(dir, folder)
        {
            acl::check_admin_only(folder)?;
        }
        acl::check(dir, acl::Others::NoAccess, Some(dir))?;
        // Files keep the entries they were created with; one copied or moved in from elsewhere
        // may be open to others although the folder is not.
        for name in STATE_FILES {
            let path = dir.join(name);
            if path.exists() {
                acl::check_file(&path, dir)?;
            }
        }
        // The folders of updates (backups, kept binaries), plugins, certificates and logs: each
        // must be a real folder (no link or junction to somewhere else) and as private as the
        // data directory, whoever created it.
        for name in STATE_DIRS {
            let path = dir.join(name);
            match std::fs::symlink_metadata(&path) {
                Ok(meta) => {
                    if acl::is_reparse_point(&meta) || !meta.is_dir() {
                        bail!(
                            "{} is a link, a junction or a file, not a folder of Kalzit's; remove it and start again",
                            path.display()
                        );
                    }
                    acl::check(&path, acl::Others::NoAccess, Some(dir))?;
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => bail!("reading {}: {e}", path.display()),
            }
        }
    }
    let probe = write_probe(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        check_unix(dir, meta.mode(), meta.uid(), probe.uid())?;
    }
    #[cfg(not(unix))]
    let _ = probe;
    Ok(())
}

#[cfg(windows)]
pub use acl::check_admin_only;

/// Creates `dir` and its missing parents; `dir` itself private like the data directory (mode
/// 0700, or the protected ACL on Windows, there also for the account that `data_dir` names: an
/// administrator's command may create what the service must open). An existing folder is left as
/// it is.
pub fn create_private_dir(dir: &Path, data_dir: &Path) -> std::io::Result<()> {
    create(dir, None, Some(data_dir))
}

/// What `prepare_plugins_dir` did with the plugins folder of the data directory.
#[derive(Debug, PartialEq, Eq)]
pub enum PluginsMove {
    /// The plugin folder is `plugins` in the data directory, or nothing was there to move.
    Nothing,
    /// The old folder was moved to the configured one.
    Moved,
    /// Both folders hold files: the configured one is used, the old one stays where it is.
    LeftBehind(std::path::PathBuf),
}

/// The plugin folder of `config` (`paths.plugins_dir`), after the data directory is prepared:
/// when it is not `plugins` in the data directory, an existing `plugins` folder there is moved to
/// it first (a rename, so on the same drive or file system only; otherwise the start stops and
/// says how to move it by hand). A missing folder is created private like the data directory, an
/// existing one must be a real folder (no link or junction) owned by the account Kalzit runs as
/// and closed to everyone else: Kalzit runs the programs in it.
pub fn prepare_plugins_dir(config: &crate::config::Config) -> Result<PluginsMove> {
    if !config.plugins_dir_moved() {
        return Ok(PluginsMove::Nothing);
    }
    let dir = config.plugins_dir();
    let old = config.paths.data_dir.join("plugins");
    // Before anything moves: a link, a file or another program's folder is refused as it is.
    check_plugins_dir_own(&dir)?;
    let outcome = move_plugins(&old, &dir)?;
    create_private_dir(&dir, &config.paths.data_dir).map_err(|e| {
        anyhow::Error::new(e).context(format!(
            "creating the plugin folder {} (paths.plugins_dir); create it for the account Kalzit runs as, \
             closed to everyone else",
            dir.display()
        ))
    })?;
    let meta =
        std::fs::symlink_metadata(&dir).with_context(|| format!("reading the plugin folder {}", dir.display()))?;
    if meta.file_type().is_symlink() || !meta.is_dir() {
        bail!(
            "the plugin folder {} is a link or a file, not a folder; point paths.plugins_dir at a folder",
            dir.display()
        );
    }
    #[cfg(windows)]
    {
        if acl::is_reparse_point(&meta) {
            bail!(
                "the plugin folder {} is a junction, not a folder; point paths.plugins_dir at a folder",
                dir.display()
            );
        }
        acl::check(&dir, acl::Others::NoAccess, None)?;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let probe = write_probe(&dir)?;
        let (mode, owner) = (meta.mode() & 0o777, meta.uid());
        if owner != probe.uid() {
            bail!(
                "the plugin folder {} belongs to uid {owner}, but Kalzit runs as uid {}; hand it over with \
                 `chown -R <kalzit user> {}`",
                dir.display(),
                probe.uid(),
                dir.display()
            );
        }
        if mode & 0o077 != 0 {
            bail!(
                "the plugin folder {} is open to group or others (mode {mode:o}), but Kalzit runs the programs in \
                 it; restrict it with `chmod 700 {}`",
                dir.display(),
                dir.display()
            );
        }
    }
    Ok(outcome)
}

/// The folders Kalzit keeps in its plugin folder (`plugins::host`); nothing else belongs there.
pub const PLUGIN_SUBFOLDERS: &[&str] = &["packages", "run", "uploads"];

/// Files the operating system's file browsers create in any folder they show (any case of the
/// name, files only); the plugin folder may hold them.
const SYSTEM_FILES: &[&str] = &["desktop.ini", "Thumbs.db", ".DS_Store"];

/// Whether the configured plugin folder `dir` may be Kalzit's: missing, or a real folder (no
/// link, junction or file) that is empty or holds only Kalzit's own subfolders. A general folder
/// (`D:\Tools`, a home folder) is refused, so the start never moves plugins into it, a restore never
/// renames it and a backup never packs it.
pub fn check_plugins_dir_own(dir: &Path) -> Result<()> {
    let meta = match std::fs::symlink_metadata(dir) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => bail!("reading the plugin folder {}: {e}", dir.display()),
    };
    #[cfg(windows)]
    let link = meta.file_type().is_symlink() || acl::is_reparse_point(&meta);
    #[cfg(not(windows))]
    let link = meta.file_type().is_symlink();
    if link || !meta.is_dir() {
        bail!(
            "the plugin folder {} is a link, a junction or a file, not a folder; point paths.plugins_dir at a \
             folder",
            dir.display()
        );
    }
    let entries = std::fs::read_dir(dir).with_context(|| format!("reading the plugin folder {}", dir.display()))?;
    for entry in entries {
        let entry = entry.with_context(|| format!("reading the plugin folder {}", dir.display()))?;
        let name = entry.file_name();
        let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
        let is_file = entry.file_type().is_ok_and(|t| t.is_file());
        let own = name.to_str().is_some_and(|n| PLUGIN_SUBFOLDERS.contains(&n)) && is_dir;
        // Files Explorer or Finder leave on their own are no sign of a general folder.
        let system = is_file && name.to_str().is_some_and(|n| SYSTEM_FILES.iter().any(|f| n.eq_ignore_ascii_case(f)));
        if !own && !system {
            bail!(
                "the plugin folder {} (paths.plugins_dir) holds {:?}, which is not Kalzit's: point it at a missing \
                 or empty folder of its own, not a folder that other files live in",
                dir.display(),
                name
            );
        }
    }
    Ok(())
}

/// Whether `entry` is one of the files a file browser leaves in a folder (`SYSTEM_FILES`).
fn is_system_file(entry: &std::fs::DirEntry) -> bool {
    entry.file_type().is_ok_and(|t| t.is_file())
        && entry.file_name().to_str().is_some_and(|n| SYSTEM_FILES.iter().any(|f| n.eq_ignore_ascii_case(f)))
}

/// Whether `entry` is one of Kalzit's subfolders (`PLUGIN_SUBFOLDERS`) with nothing in it.
fn is_empty_own_subfolder(entry: &std::fs::DirEntry) -> bool {
    entry.file_type().is_ok_and(|t| t.is_dir())
        && entry.file_name().to_str().is_some_and(|n| PLUGIN_SUBFOLDERS.contains(&n))
        && std::fs::read_dir(entry.path()).is_ok_and(|mut d| d.next().is_none())
}

/// Whether the plugin folder `dir` holds anything that counts: files a file browser left and
/// empty subfolders of Kalzit's own do not.
fn has_plugin_entries(dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else { return false };
    entries.flatten().any(|e| !is_system_file(&e) && !is_empty_own_subfolder(&e))
}

/// Removes a plugin folder that holds nothing that counts (`has_plugin_entries`): its system
/// files and empty subfolders first, then the folder.
fn remove_empty_plugin_dir(dir: &Path) -> std::io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        if is_system_file(&entry) {
            std::fs::remove_file(entry.path())?;
        } else if is_empty_own_subfolder(&entry) {
            std::fs::remove_dir(entry.path())?;
        }
    }
    std::fs::remove_dir(dir)
}

/// Moves `old` (the data directory's `plugins`) to `new` when `old` holds anything: into a
/// missing or empty `new` with a rename. Both holding files leaves `old` where it is. Files a file
/// browser left and empty subfolders of Kalzit's own count as empty on both sides.
fn move_plugins(old: &Path, new: &Path) -> Result<PluginsMove> {
    let has_entries = has_plugin_entries;
    match std::fs::symlink_metadata(old) {
        Ok(meta) if meta.is_dir() && !meta.file_type().is_symlink() => {}
        _ => return Ok(PluginsMove::Nothing),
    }
    if !has_entries(old) {
        return Ok(PluginsMove::Nothing);
    }
    if has_entries(new) {
        return Ok(PluginsMove::LeftBehind(old.to_path_buf()));
    }
    if new.exists() {
        // An empty folder made for it: the moved one takes its place with its own permissions.
        remove_empty_plugin_dir(new).with_context(|| format!("replacing the empty plugin folder {}", new.display()))?;
    } else if let Some(parent) = new.parent() {
        std::fs::create_dir_all(parent).with_context(|| format!("creating {}", parent.display()))?;
    }
    std::fs::rename(old, new).map_err(|e| {
        anyhow::anyhow!(
            "moving the plugin folder {} to {} (paths.plugins_dir) failed: {e}. With Kalzit stopped, move the \
             folder there by hand (on another drive: copy it and delete the old one), or leave paths.plugins_dir \
             out to keep using it where it is",
            old.display(),
            new.display()
        )
    })?;
    Ok(PluginsMove::Moved)
}

/// Files in the data directory that hold the server's state; each must be private on its own.
#[cfg(windows)]
pub const STATE_FILES: &[&str] = &[
    "kalzit.db",
    "kalzit.db-wal",
    "kalzit.db-shm",
    "secrets.key",
    "secrets.key.dpapi",
    crate::routes::setup::TOKEN_FILE,
];

/// Folders in the data directory whose content Kalzit runs, restores or serves: checked at start
/// like the data directory itself.
#[cfg(windows)]
pub const STATE_DIRS: &[&str] = &["updates", "plugins", "tls", "logs"];

/// The path in canonical, lower-case form: Windows paths compare without regard to case and
/// to how they were spelled (`C:\ProgramData` versus `c:\programdata\.\`). `None` when it does
/// not exist.
#[cfg(windows)]
fn canonical_lower(path: &Path) -> Option<std::path::PathBuf> {
    let canonical = std::fs::canonicalize(path).ok()?;
    Some(std::path::PathBuf::from(canonical.to_string_lossy().to_lowercase()))
}

/// The absolute path as written (no links resolved), lower-case.
#[cfg(windows)]
fn lexical_lower(path: &Path) -> Option<std::path::PathBuf> {
    let absolute = std::path::absolute(path).ok()?;
    Some(std::path::PathBuf::from(absolute.to_string_lossy().to_lowercase()))
}

/// Whether `path` is `folder` or lies inside it, as written or with links resolved: a junction
/// in either path cannot move it out of view.
#[cfg(windows)]
pub fn is_within(path: &Path, folder: &Path) -> bool {
    let paths = [lexical_lower(path), canonical_lower(path)];
    let folders = [lexical_lower(folder), canonical_lower(folder)];
    paths.iter().flatten().any(|p| folders.iter().flatten().any(|f| p.starts_with(f)))
}

/// Whether `file` lies directly in `folder`.
#[cfg(windows)]
pub fn is_directly_in(file: &Path, folder: &Path) -> bool {
    match (canonical_lower(file), canonical_lower(folder)) {
        (Some(file), Some(folder)) => file.parent() == Some(folder.as_path()),
        _ => false,
    }
}

fn creation_hint(dir: &Path, e: &std::io::Error) -> String {
    if e.kind() != std::io::ErrorKind::PermissionDenied {
        return " (set paths.data_dir to use another place)".into();
    }
    #[cfg(unix)]
    {
        let user = std::env::var("USER").or_else(|_| std::env::var("LOGNAME")).unwrap_or_else(|_| "kalzit".into());
        format!(
            ": the account may not create it. Create it as root with `sudo install -d -o {user} -m 0700 {}`, or let \
             systemd create it with `StateDirectory=kalzit` and `StateDirectoryMode=0700` in the unit",
            dir.display()
        )
    }
    #[cfg(not(unix))]
    {
        let _ = dir;
        ": the account may not create it; create it from an elevated prompt or set paths.data_dir".into()
    }
}

/// Creates the directory and missing parents. Only the directory itself (and on Windows
/// `config_folder`) gets a private mode or ACL, set atomically at creation; an existing
/// directory is never changed, only checked. `data_dir` names the account that keeps its access
/// to a folder made for it (Windows).
fn create(dir: &Path, config_folder: Option<&Path>, data_dir: Option<&Path>) -> std::io::Result<()> {
    let mut missing = Vec::new();
    let mut current = Some(dir);
    while let Some(path) = current.filter(|p| !p.as_os_str().is_empty() && !p.exists()) {
        missing.push(path);
        current = path.parent();
    }
    for path in missing.into_iter().rev() {
        let created = if path == dir {
            create_private(path, data_dir)
        } else if Some(path) == config_folder {
            create_config_folder(path)
        } else {
            std::fs::create_dir(path)
        };
        match created {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            other => other?,
        }
    }
    Ok(())
}

#[cfg(unix)]
fn create_private(dir: &Path, _data_dir: Option<&Path>) -> std::io::Result<()> {
    use std::os::unix::fs::DirBuilderExt;
    std::fs::DirBuilder::new().mode(0o700).create(dir)
}

#[cfg(windows)]
fn create_private(dir: &Path, data_dir: Option<&Path>) -> std::io::Result<()> {
    let sddl = data_dir.map_or_else(|| Ok(acl::DIR_SDDL.to_string()), acl::private_dir_sddl)?;
    acl::create_dir(dir, &sddl)
}

#[cfg(windows)]
fn create_config_folder(dir: &Path) -> std::io::Result<()> {
    acl::create_dir(dir, acl::CONFIG_DIR_SDDL)
}

#[cfg(not(windows))]
fn create_config_folder(dir: &Path) -> std::io::Result<()> {
    std::fs::create_dir(dir)
}

/// Writes and removes a probe file; its metadata tells which account the process writes as.
fn write_probe(dir: &Path) -> Result<std::fs::Metadata> {
    let probe = dir.join(format!(".kalzit-write-check-{:016x}", rand::random::<u64>()));
    let file = std::fs::OpenOptions::new().write(true).create_new(true).open(&probe).with_context(|| {
        format!(
            "the data directory {} is not writable by the account Kalzit runs as; grant it write access \
             or set paths.data_dir",
            dir.display()
        )
    })?;
    let meta = file.metadata();
    drop(file);
    if let Err(e) = std::fs::remove_file(&probe) {
        tracing::warn!("removing the write check file {}: {e}", probe.display());
    }
    meta.with_context(|| format!("reading the write check file {}", probe.display()))
}

/// The data directory must belong to the account Kalzit runs as (the owner of the probe file)
/// and be closed to group and others.
#[cfg(unix)]
fn check_unix(dir: &Path, mode: u32, dir_uid: u32, process_uid: u32) -> Result<()> {
    if dir_uid != process_uid {
        bail!(
            "the data directory {} belongs to uid {dir_uid}, but Kalzit runs as uid {process_uid}; \
             hand it over with `chown -R <kalzit user> {}` or run Kalzit as its owner",
            dir.display(),
            dir.display()
        );
    }
    let mode = mode & 0o777;
    if mode & 0o077 != 0 {
        bail!(
            "the data directory {} is open to group or others (mode {mode:o}), but it holds password hashes \
             and sessions; restrict it with `chmod 700 {}` (in a systemd unit: StateDirectoryMode=0700)",
            dir.display(),
            dir.display()
        );
    }
    Ok(())
}

#[cfg(windows)]
pub mod acl {
    //! Explicit, protected DACLs (not inherited from the parent), set when an object is created,
    //! and the check of an existing object's owner and DACL.

    use std::path::{Path, PathBuf};

    use anyhow::{Result, bail};
    use windows::Win32::Foundation::{CloseHandle, GENERIC_WRITE, HANDLE, HLOCAL, LocalFree};
    use windows::Win32::Security::Authorization::{
        ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, GetNamedSecurityInfoW,
        SDDL_REVISION_1, SE_FILE_OBJECT, SetNamedSecurityInfoW,
    };
    use windows::Win32::Security::{
        ACCESS_ALLOWED_ACE, ACE_HEADER, ACL, ACL_SIZE_INFORMATION, AclSizeInformation, DACL_SECURITY_INFORMATION,
        GetAce, GetAclInformation, GetSecurityDescriptorDacl, GetSecurityDescriptorOwner, GetTokenInformation,
        LookupAccountSidW, OBJECT_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION,
        PROTECTED_DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, PSID, SECURITY_ATTRIBUTES, SID_NAME_USE,
        SidTypeAlias, SidTypeGroup, SidTypeUser, SidTypeWellKnownGroup, TOKEN_QUERY, TOKEN_USER, TokenUser,
    };
    use windows::Win32::Storage::FileSystem::{
        CREATE_NEW, CreateDirectoryW, CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_MODE,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    use windows::core::{HSTRING, PCWSTR, PWSTR};

    /// A single file: full access for SYSTEM, Administrators and the owner. In the data directory
    /// use `private_file_sddl`, or the service cannot open what an administrator's command wrote.
    pub const FILE_SDDL: &str = "D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;OW)";
    /// The data directory: the same entries, inherited by the files and folders created in it.
    pub const DIR_SDDL: &str = "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;OW)";
    /// `%ProgramData%\Kalzit`: SYSTEM and Administrators full, Users read and execute (the service
    /// account reads `kalzit.toml`), no create rights for users. The creating account may read
    /// the folder and add subfolders (not inherited), so a service account can create `data`,
    /// but it can neither write files there nor change the folder's entries.
    pub const CONFIG_DIR_SDDL: &str = "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)(A;;0x1200ad;;;OW)";

    pub const SYSTEM: &str = "S-1-5-18";
    pub const ADMINISTRATORS: &str = "S-1-5-32-544";
    const USERS: &str = "S-1-5-32-545";
    pub const OWNER_RIGHTS: &str = "S-1-3-4";
    /// Only creators get it, and only those who may create files here, which the check limits
    /// to the trusted accounts.
    pub const CREATOR_OWNER: &str = "S-1-3-0";

    const ACCESS_ALLOWED: u8 = 0;
    const ACCESS_DENIED: u8 = 1;
    const ACCESS_ALLOWED_CALLBACK: u8 = 9;
    const ACCESS_DENIED_OBJECT: u8 = 6;
    const ACCESS_DENIED_CALLBACK: u8 = 10;
    const ACCESS_DENIED_CALLBACK_OBJECT: u8 = 12;
    const READ_ATTRIBUTES: u32 = 0x80;
    pub const DELETE: u32 = 0x1_0000;
    const READ_CONTROL: u32 = 0x2_0000;
    pub const WRITE_DAC: u32 = 0x4_0000;
    pub const WRITE_OWNER: u32 = 0x8_0000;
    const SYNCHRONIZE: u32 = 0x10_0000;
    pub const GENERIC_ALL: u32 = 0x1000_0000;
    /// Full access to a file or folder (`FA`).
    const FULL: u32 = 0x1f_01ff;
    /// Read data or list, read extended attributes, generic read.
    pub const READ_MASK: u32 = 0x1 | 0x8 | 0x8000_0000;
    /// Write or append data (create files or folders), write extended attributes, delete
    /// children, write attributes, delete, change the DACL or owner, generic write or all.
    pub const WRITE_MASK: u32 =
        0x2 | 0x4 | 0x10 | 0x40 | 0x100 | 0x1_0000 | 0x4_0000 | 0x8_0000 | 0x4000_0000 | 0x1000_0000;

    /// What accounts other than SYSTEM, Administrators and Kalzit's own may do.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Others {
        NoAccess,
        ReadOnly,
    }

    /// A self-relative security descriptor from SDDL, freed on drop.
    struct Descriptor(PSECURITY_DESCRIPTOR);

    impl Descriptor {
        fn from_sddl(sddl: &str) -> std::io::Result<Self> {
            let mut sd = PSECURITY_DESCRIPTOR::default();
            // SAFETY: `sddl` lives in the HSTRING for the call; the conversion validates it and
            // on success stores a LocalAlloc'ed descriptor in `sd`, owned by the returned value.
            unsafe {
                ConvertStringSecurityDescriptorToSecurityDescriptorW(
                    &HSTRING::from(sddl),
                    SDDL_REVISION_1,
                    &mut sd,
                    None,
                )
            }
            .map_err(io_error)?;
            Ok(Self(sd))
        }

        /// Sets the descriptor's DACL on `path` as a protected DACL, with auto-inheritance to the
        /// objects inside it.
        fn apply(&self, path: &Path) -> std::io::Result<()> {
            let mut present = windows::core::BOOL::default();
            let mut defaulted = windows::core::BOOL::default();
            let mut dacl: *mut ACL = std::ptr::null_mut();
            // SAFETY: `self.0` is a valid descriptor; `dacl` receives a pointer into it.
            unsafe { GetSecurityDescriptorDacl(self.0, &mut present, &mut dacl, &mut defaulted) }.map_err(io_error)?;
            let info = OBJECT_SECURITY_INFORMATION(DACL_SECURITY_INFORMATION.0 | PROTECTED_DACL_SECURITY_INFORMATION.0);
            // SAFETY: `dacl` points into `self`, which outlives the call.
            let status = unsafe {
                SetNamedSecurityInfoW(
                    &HSTRING::from(path.as_os_str()),
                    SE_FILE_OBJECT,
                    info,
                    None,
                    None,
                    Some(dacl.cast_const()),
                    None,
                )
            };
            if status.0 == 0 { Ok(()) } else { Err(std::io::Error::from_raw_os_error(status.0 as i32)) }
        }

        fn attributes(&self) -> SECURITY_ATTRIBUTES {
            SECURITY_ATTRIBUTES {
                nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: self.0.0,
                bInheritHandle: false.into(),
            }
        }
    }

    impl Drop for Descriptor {
        fn drop(&mut self) {
            // SAFETY: the descriptor was allocated with LocalAlloc and is freed once.
            unsafe { LocalFree(Some(HLOCAL(self.0.0))) };
        }
    }

    fn io_error(e: windows::core::Error) -> std::io::Error {
        let code = e.code().0 as u32;
        // HRESULT_FROM_WIN32: facility 7 carries the Win32 error code in the low word.
        if code & 0xFFFF_0000 == 0x8007_0000 {
            std::io::Error::from_raw_os_error((code & 0xFFFF) as i32)
        } else {
            std::io::Error::other(e)
        }
    }

    /// Creates a directory that has the DACL from `sddl` from its first moment. The DACL is then
    /// set once more through the auto-inheritance API: a descriptor passed at creation does not
    /// mark its entries as inheritable the modern way, so files created inside would get copies
    /// instead of inherited entries.
    ///
    /// Until then the creating account also holds read-control, write-DAC, delete,
    /// read-attributes and synchronize (not inherited): an `OW` entry replaces the owner's implicit right to
    /// change the DACL, `CONFIG_DIR_SDDL` grants the owner less than that, and the cleanup after
    /// a failed update must be able to open and remove the directory.
    pub fn create_dir(path: &Path, sddl: &str) -> std::io::Result<()> {
        let initial = Descriptor::from_sddl(&initial_sddl(sddl))?;
        let attributes = initial.attributes();
        // SAFETY: `attributes` points at `initial`, which outlives the call.
        unsafe { CreateDirectoryW(&HSTRING::from(path.as_os_str()), Some(&attributes)) }.map_err(io_error)?;
        if let Err(e) = Descriptor::from_sddl(sddl).and_then(|sd| sd.apply(path)) {
            // Private already, but not as intended; leave nothing half-done behind.
            if let Err(removal) = std::fs::remove_dir(path) {
                tracing::warn!("removing the new directory {} after a failed ACL update: {removal}", path.display());
            }
            return Err(e);
        }
        Ok(())
    }

    /// The descriptor a directory is created with before its final DACL is set.
    pub(super) fn initial_sddl(sddl: &str) -> String {
        format!("{sddl}(A;;0x{:x};;;OW)", READ_CONTROL | WRITE_DAC | DELETE | READ_ATTRIBUTES | SYNCHRONIZE)
    }

    /// Creates a new file (it must not exist) that has the DACL from `sddl` from its first moment.
    pub fn create_file(path: &Path, sddl: &str) -> std::io::Result<std::fs::File> {
        use std::os::windows::io::FromRawHandle;
        let sd = Descriptor::from_sddl(sddl)?;
        let attributes = sd.attributes();
        // SAFETY: `attributes` points at `sd`, which outlives the call.
        let handle = unsafe {
            CreateFileW(
                &HSTRING::from(path.as_os_str()),
                GENERIC_WRITE.0,
                FILE_SHARE_MODE(0),
                Some(&attributes),
                CREATE_NEW,
                FILE_ATTRIBUTE_NORMAL,
                None,
            )
        }
        .map_err(io_error)?;
        // SAFETY: `handle` is a new, valid file handle that the File now owns and closes.
        Ok(unsafe { std::fs::File::from_raw_handle(handle.0) })
    }

    /// Replaces the DACL of an existing object with the protected DACL from `sddl` (the secrets
    /// key file before it is written; tests build exposed folders with it).
    pub fn restrict(path: &Path, sddl: &str) -> std::io::Result<()> {
        Descriptor::from_sddl(sddl)?.apply(path)
    }

    /// Makes the Administrators group the owner of `path` (the service setup, run elevated).
    pub fn set_owner_administrators(path: &Path) -> std::io::Result<()> {
        set_owner(path, ADMINISTRATORS)
    }

    pub(super) fn set_owner(path: &Path, sid: &str) -> std::io::Result<()> {
        let sd = Descriptor::from_sddl(&format!("O:{sid}"))?;
        let mut owner = PSID::default();
        let mut defaulted = windows::core::BOOL::default();
        // SAFETY: `sd.0` is a valid descriptor; `owner` receives a pointer into it.
        unsafe { GetSecurityDescriptorOwner(sd.0, &mut owner, &mut defaulted) }.map_err(io_error)?;
        // SAFETY: `owner` points into `sd`, which outlives the call.
        let status = unsafe {
            SetNamedSecurityInfoW(
                &HSTRING::from(path.as_os_str()),
                SE_FILE_OBJECT,
                OWNER_SECURITY_INFORMATION,
                Some(owner),
                None,
                None,
                None,
            )
        };
        if status.0 == 0 { Ok(()) } else { Err(std::io::Error::from_raw_os_error(status.0 as i32)) }
    }

    /// The string form (`S-1-5-...`) of a SID.
    ///
    /// SAFETY: `sid` must point at a valid SID.
    unsafe fn sid_string(sid: PSID) -> std::io::Result<String> {
        let mut text = PWSTR::null();
        // SAFETY: `sid` is valid (caller); `text` receives a LocalAlloc'ed string.
        unsafe { ConvertSidToStringSidW(sid, &mut text) }.map_err(io_error)?;
        // SAFETY: the conversion returned a NUL-terminated wide string, freed right after.
        let s = unsafe { text.to_string() }.map_err(std::io::Error::other);
        unsafe { LocalFree(Some(HLOCAL(text.0.cast()))) };
        s
    }

    /// The SID of the account this process runs as.
    pub fn current_user() -> std::io::Result<String> {
        let mut token = HANDLE::default();
        // SAFETY: the pseudo handle of the own process; `token` receives a handle closed below.
        unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }.map_err(io_error)?;
        let mut needed = 0u32;
        // SAFETY: a size query with no buffer; it fails with "insufficient buffer" by design.
        let _ = unsafe { GetTokenInformation(token, TokenUser, None, 0, &mut needed) };
        // u64 elements keep the TOKEN_USER at the start suitably aligned.
        let mut buffer = vec![0u64; (needed as usize).div_ceil(8)];
        // SAFETY: `buffer` holds at least `needed` bytes.
        let read =
            unsafe { GetTokenInformation(token, TokenUser, Some(buffer.as_mut_ptr().cast()), needed, &mut needed) };
        // SAFETY: `token` was opened above and is closed once.
        let _ = unsafe { CloseHandle(token) };
        read.map_err(io_error)?;
        // SAFETY: on success the buffer starts with a TOKEN_USER whose SID points into it.
        unsafe { sid_string((*buffer.as_ptr().cast::<TOKEN_USER>()).User.Sid) }
    }

    /// A service account by its SID: a service of its own (not `NT SERVICE\ALL SERVICES`),
    /// LocalService or NetworkService.
    fn is_service(sid: &str) -> bool {
        (sid.starts_with("S-1-5-80-") && sid != "S-1-5-80-0") || ["S-1-5-19", "S-1-5-20"].contains(&sid)
    }

    /// Read access to a file, or full access when `full`.
    fn grants(e: &Entry, full: bool) -> bool {
        e.mask & GENERIC_ALL != 0 || if full { e.mask & FULL == FULL } else { e.mask & (0x1 | 0x8000_0000) != 0 }
    }

    /// Whether `sid` has read or full access by name, or as the owner with an owner entry.
    fn has_access(owner: &str, dacl: &[Entry], sid: &str, full: bool) -> bool {
        dacl.iter().any(|e| (e.sid == sid || (owner == sid && e.sid == OWNER_RIGHTS)) && grants(e, full))
    }

    /// The accounts other than SYSTEM, Administrators and the plugin sandbox's SIDs that own the
    /// object or may read or write it.
    fn accounts<'a>(owner: &'a str, dacl: &'a [Entry]) -> Vec<&'a str> {
        let sandbox = |sid: &str| sid.starts_with("S-1-9-") || sid.starts_with("S-1-15-2-");
        let mut accounts: Vec<&str> =
            dacl.iter().filter(|e| e.mask & (READ_MASK | WRITE_MASK) != 0).map(|e| e.sid.as_str()).collect();
        accounts.push(owner);
        accounts.retain(|sid| ![SYSTEM, ADMINISTRATORS, OWNER_RIGHTS, CREATOR_OWNER].contains(sid) && !sandbox(sid));
        accounts.sort_unstable();
        accounts.dedup();
        accounts
    }

    /// The one account besides SYSTEM and Administrators that `folder` (the data directory)
    /// belongs to: the account Kalzit runs as, also when an administrator's command asks. A
    /// service with full access, or the person who owns the folder. `None` when nobody is certain:
    /// several accounts, a group, a person who only has an entry, a denying entry, or a name
    /// Windows cannot look up now (`access_report` says so after a command).
    pub fn folder_account(folder: &Path) -> std::io::Result<Option<String>> {
        let (owner, dacl, denies) = read_entries(folder, true)?;
        let account = if denies { None } else { only_account(&owner, dacl.as_deref()) };
        Ok(account.filter(|sid| is_service(sid) || look_up(sid).is_ok_and(|(_, kind)| kind == SidTypeUser)))
    }

    /// `folder_account` by the entries alone.
    pub(super) fn only_account(owner: &str, dacl: Option<&[Entry]>) -> Option<String> {
        let dacl = dacl?;
        let [account] = accounts(owner, dacl)[..] else { return None };
        ((owner == account || is_service(account)) && has_access(owner, dacl, account, true))
            .then(|| account.to_string())
    }

    /// The name (`DOMAIN\name`) and kind of the account `sid`.
    fn look_up(sid: &str) -> std::io::Result<(String, SID_NAME_USE)> {
        let sd = Descriptor::from_sddl(&format!("O:{sid}"))?;
        let mut psid = PSID::default();
        let mut defaulted = windows::core::BOOL::default();
        // SAFETY: `sd.0` is a valid descriptor; `psid` receives a pointer into it.
        unsafe { GetSecurityDescriptorOwner(sd.0, &mut psid, &mut defaulted) }.map_err(io_error)?;
        // Names are at most 256 characters and domains 255, each with its NUL.
        let (mut name, mut domain) = ([0u16; 257], [0u16; 256]);
        let (mut name_len, mut domain_len) = (name.len() as u32, domain.len() as u32);
        let mut kind = SID_NAME_USE::default();
        // SAFETY: the buffers are writable for the lengths passed; `psid` points into `sd`.
        unsafe {
            LookupAccountSidW(
                PCWSTR::null(),
                psid,
                Some(PWSTR(name.as_mut_ptr())),
                &mut name_len,
                Some(PWSTR(domain.as_mut_ptr())),
                &mut domain_len,
                &mut kind,
            )
        }
        .map_err(io_error)?;
        let text = |buffer: &[u16], len: u32| String::from_utf16_lossy(&buffer[..(len as usize).min(buffer.len())]);
        Ok((format!("{}\\{}", text(&domain, domain_len), text(&name, name_len)), kind))
    }

    /// `sid` with its name, for messages.
    fn account_name(sid: &str) -> String {
        look_up(sid).map_or_else(|_| sid.to_string(), |(name, _)| format!("{name} ({sid})"))
    }

    /// `FILE_SDDL` for a file in `folder`, plus the account the folder belongs to: a file that an
    /// administrator's command writes belongs to Administrators, and the service keeps its access.
    pub fn private_file_sddl(folder: &Path) -> std::io::Result<String> {
        let account = folder_account(folder)?;
        Ok(account.map_or_else(|| FILE_SDDL.to_string(), |sid| format!("{FILE_SDDL}(A;;FA;;;{sid})")))
    }

    /// `DIR_SDDL` with the account `folder` belongs to, like `private_file_sddl`.
    pub fn private_dir_sddl(folder: &Path) -> std::io::Result<String> {
        let account = folder_account(folder)?;
        Ok(account.map_or_else(|| DIR_SDDL.to_string(), |sid| format!("{DIR_SDDL}(A;OICI;FA;;;{sid})")))
    }

    /// The first object in `path` (itself included, links not followed) that `sid` may not read.
    fn closed_to(path: &Path, sid: &str) -> std::io::Result<Option<PathBuf>> {
        let (owner, dacl, denies) = read_entries(path, true)?;
        if denies || dacl.is_some_and(|dacl| !has_access(&owner, &dacl, sid, false)) {
            return Ok(Some(path.to_path_buf()));
        }
        let meta = std::fs::symlink_metadata(path)?;
        if meta.is_dir() && !is_reparse_point(&meta) {
            for entry in std::fs::read_dir(path)? {
                if let Some(closed) = closed_to(&entry?.path(), sid)? {
                    return Ok(Some(closed));
                }
            }
        }
        Ok(None)
    }

    /// After an administrator's command wrote `path`: for every account with full access to the
    /// data directory, whether it can read what was written. One line each, for the command's output.
    pub fn access_report(path: &Path, data_dir: &Path) -> Vec<String> {
        let unread = |e: std::io::Error| {
            vec![format!("warning: whether Kalzit's account can open {} could not be checked: {e}", path.display())]
        };
        let (owner, dacl, _) = match read_entries(data_dir, true) {
            Ok(read) => read,
            Err(e) => return unread(e),
        };
        let dacl = dacl.unwrap_or_default();
        let mut lines = Vec::new();
        for sid in accounts(&owner, &dacl).into_iter().filter(|sid| has_access(&owner, &dacl, sid, true)) {
            let name = account_name(sid);
            let closed = match closed_to(path, sid) {
                Ok(Some(closed)) => closed,
                Ok(None) => {
                    lines.push(format!("{} is open to {name}, like the data directory", path.display()));
                    continue;
                }
                Err(e) => return unread(e),
            };
            let group = !is_service(sid)
                && look_up(sid)
                    .is_ok_and(|(_, kind)| [SidTypeGroup, SidTypeAlias, SidTypeWellKnownGroup].contains(&kind));
            lines.push(if group {
                format!("warning: the data directory is open to the group {name}, {} is not", closed.display())
            } else {
                let inherit = if closed.is_dir() { "(OI)(CI)" } else { "" };
                format!(
                    "warning: {name} has access to the data directory, but not to {p}. If Kalzit runs as that \
                     account, it cannot start: run `icacls \"{p}\" /grant \"*{sid}:{inherit}F\"` first",
                    p = closed.display()
                )
            });
        }
        lines
    }

    /// What to say when the account Kalzit runs as may not open `path`; empty for other errors. A
    /// command that opens it only when it is certain that this is Kalzit's own: an object in the
    /// data directory of this very account (an administrator's command of an earlier version closed
    /// it), without a link on the way.
    pub fn denied_hint(path: &Path, data_dir: &Path, e: &std::io::Error) -> String {
        if e.kind() != std::io::ErrorKind::PermissionDenied {
            return String::new();
        }
        let Ok(me) = current_user() else { return String::new() };
        let own = folder_account(data_dir).is_ok_and(|account| account.as_deref() == Some(me.as_str()));
        if !own {
            return format!(
                ". Kalzit was started as {}, and the data directory {} belongs to another account or to the Kalzit \
                 service. Start that service instead, or set paths.data_dir to a folder of your own",
                account_name(&me),
                data_dir.display()
            );
        }
        let Some(is_dir) = real_object_in(path, data_dir) else { return String::new() };
        let inherit = if is_dir { "(OI)(CI)" } else { "" };
        format!(
            ". The account Kalzit runs as may not open it, probably because a command run as administrator created \
             it. From an elevated prompt, run `icacls \"{}\" /grant \"*{me}:{inherit}F\"`, then start Kalzit again",
            path.display()
        )
    }

    /// Whether `path`, inside `folder`, is a folder; `None` when it is not inside, or when it or a
    /// folder on the way is a link or junction.
    fn real_object_in(path: &Path, folder: &Path) -> Option<bool> {
        let rest = path.strip_prefix(folder).ok()?;
        let mut current = folder.to_path_buf();
        let mut is_dir = None;
        for part in rest.components() {
            let std::path::Component::Normal(part) = part else { return None };
            current.push(part);
            let meta = std::fs::symlink_metadata(&current).ok().filter(|meta| !is_reparse_point(meta))?;
            is_dir = Some(meta.is_dir());
        }
        is_dir
    }

    /// An access entry of a DACL.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct Entry {
        pub sid: String,
        pub mask: u32,
    }

    /// The owner and the allow entries of the DACL (`None`: no DACL, which allows everyone
    /// everything). Deny entries only take rights away and are left out.
    pub fn read(path: &Path) -> std::io::Result<(String, Option<Vec<Entry>>)> {
        read_entries(path, false).map(|(owner, dacl, _)| (owner, dacl))
    }

    /// `read` without the inherit-only entries, which say what objects created inside get, not
    /// what the object itself allows.
    pub fn read_effective(path: &Path) -> std::io::Result<(String, Option<Vec<Entry>>)> {
        read_entries(path, true).map(|(owner, dacl, _)| (owner, dacl))
    }

    /// Whether `meta` (from `symlink_metadata`) is a link, a junction or another reparse point.
    pub fn is_reparse_point(meta: &std::fs::Metadata) -> bool {
        use std::os::windows::fs::MetadataExt;
        // FILE_ATTRIBUTE_REPARSE_POINT
        meta.file_attributes() & 0x400 != 0
    }

    /// The owner, the allow entries, and whether there is any deny entry.
    fn read_entries(path: &Path, skip_inherit_only: bool) -> std::io::Result<(String, Option<Vec<Entry>>, bool)> {
        let mut owner = PSID::default();
        let mut dacl: *mut ACL = std::ptr::null_mut();
        let mut sd = PSECURITY_DESCRIPTOR::default();
        let info = OBJECT_SECURITY_INFORMATION(OWNER_SECURITY_INFORMATION.0 | DACL_SECURITY_INFORMATION.0);
        // SAFETY: the out pointers are valid; on success `sd` is a LocalAlloc'ed descriptor that
        // `owner` and `dacl` point into, freed by the guard below.
        let status = unsafe {
            GetNamedSecurityInfoW(
                &HSTRING::from(path.as_os_str()),
                SE_FILE_OBJECT,
                info,
                Some(&mut owner),
                None,
                Some(&mut dacl),
                None,
                &mut sd,
            )
        };
        if status.0 != 0 {
            return Err(std::io::Error::from_raw_os_error(status.0 as i32));
        }
        let _guard = Descriptor(sd);
        // SAFETY: `owner` points into the descriptor, alive until the guard drops.
        let owner = unsafe { sid_string(owner) }?;
        if dacl.is_null() {
            return Ok((owner, None, false));
        }
        let mut size = ACL_SIZE_INFORMATION::default();
        // SAFETY: `dacl` is a valid ACL; `size` has the size passed.
        unsafe {
            GetAclInformation(
                dacl,
                (&raw mut size).cast(),
                std::mem::size_of::<ACL_SIZE_INFORMATION>() as u32,
                AclSizeInformation,
            )
        }
        .map_err(io_error)?;
        let mut entries = Vec::new();
        let mut denies = false;
        for index in 0..size.AceCount {
            let mut ace = std::ptr::null_mut();
            // SAFETY: `index` is below the ACE count; `ace` receives a pointer into the ACL.
            unsafe { GetAce(dacl, index, &mut ace) }.map_err(io_error)?;
            // SAFETY: every ACE starts with an ACE_HEADER.
            let header = unsafe { *ace.cast::<ACE_HEADER>() };
            denies |= matches!(
                header.AceType,
                ACCESS_DENIED | ACCESS_DENIED_OBJECT | ACCESS_DENIED_CALLBACK | ACCESS_DENIED_CALLBACK_OBJECT
            );
            // INHERIT_ONLY_ACE
            if skip_inherit_only && header.AceFlags & 0x08 != 0 {
                continue;
            }
            match header.AceType {
                ACCESS_ALLOWED | ACCESS_ALLOWED_CALLBACK => {
                    // SAFETY: both types share the ACCESS_ALLOWED_ACE layout, the SID starts at
                    // `SidStart` and lies within the ACE.
                    let allowed = ace.cast::<ACCESS_ALLOWED_ACE>();
                    let mask = unsafe { (*allowed).Mask };
                    let sid = unsafe { sid_string(PSID((&raw mut (*allowed).SidStart).cast())) }?;
                    entries.push(Entry { sid, mask });
                }
                ACCESS_DENIED | ACCESS_DENIED_OBJECT | ACCESS_DENIED_CALLBACK | ACCESS_DENIED_CALLBACK_OBJECT => {}
                // Object and other allow types are not used on files; treat them as open.
                other => entries.push(Entry { sid: format!("(ACE type {other})"), mask: u32::MAX }),
            }
        }
        Ok((owner, Some(entries), denies))
    }

    /// What is wrong with `owner` and `dacl`, or `None` when only SYSTEM, Administrators and
    /// `me` own and may change the object, and others may at most do what `others` allows.
    pub fn problem(owner: &str, dacl: Option<&[Entry]>, me: &str, others: Others) -> Option<String> {
        let trusted = |sid: &str| [SYSTEM, ADMINISTRATORS, OWNER_RIGHTS, CREATOR_OWNER, me].contains(&sid);
        if ![SYSTEM, ADMINISTRATORS, me].contains(&owner) {
            return Some(format!(
                "it is owned by {owner}, not by SYSTEM, Administrators or the account Kalzit runs as ({me})"
            ));
        }
        let Some(dacl) = dacl else {
            return Some("it has no access list, so everyone has full access".into());
        };
        // In the configuration folder the owner may be a non-admin service account; an owner
        // entry that can still change the DACL (left from creation) would let it open the folder.
        // SYSTEM and Administrators may change it anyway.
        if others == Others::ReadOnly
            && ![SYSTEM, ADMINISTRATORS].contains(&owner)
            && dacl.iter().any(|e| e.sid == OWNER_RIGHTS && e.mask & (WRITE_DAC | WRITE_OWNER | GENERIC_ALL) != 0)
        {
            return Some("its owner entry may still change the access list (left from an interrupted creation)".into());
        }
        let refused = match others {
            Others::NoAccess => READ_MASK | WRITE_MASK,
            Others::ReadOnly => WRITE_MASK,
        };
        let exposed: Vec<&str> =
            dacl.iter().filter(|e| !trusted(&e.sid) && e.mask & refused != 0).map(|e| e.sid.as_str()).collect();
        if exposed.is_empty() {
            return None;
        }
        let what = if others == Others::NoAccess { "read or write" } else { "write" };
        Some(format!("{} may {what} it", exposed.join(", ")))
    }

    /// Refuses an object that others own or may read or write (`Others::NoAccess`), or write
    /// (`Others::ReadOnly`), with an `icacls` command that fixes it. `data_dir` is the data
    /// directory when `path` is that or in it, for the message when `path` may not be opened.
    pub fn check(path: &Path, others: Others, data_dir: Option<&Path>) -> Result<()> {
        let me = current_user().map_err(|e| anyhow::anyhow!("reading the account Kalzit runs as: {e}"))?;
        let Some(problem) = find_problem(path, &me, others, data_dir)? else { return Ok(()) };
        let inherit = if path.is_dir() { "(OI)(CI)" } else { "" };
        let users = match others {
            Others::NoAccess => format!("*{me}:{inherit}F"),
            Others::ReadOnly => format!("*{USERS}:{inherit}RX"),
        };
        bail!(
            "{} is not private enough: {problem}. From an elevated prompt, run \
             `icacls \"{p}\" /setowner *{ADMINISTRATORS}` and \
             `icacls \"{p}\" /inheritance:r /grant:r *{SYSTEM}:{inherit}F *{ADMINISTRATORS}:{inherit}F {users}`, \
             then remove the other entries with `icacls \"{p}\" /remove <account>`",
            path.display(),
            p = path.display(),
        )
    }

    fn find_problem(path: &Path, me: &str, others: Others, data_dir: Option<&Path>) -> Result<Option<String>> {
        let (owner, dacl) = read(path).map_err(|e| {
            let hint = data_dir.map(|data_dir| denied_hint(path, data_dir, &e)).unwrap_or_default();
            anyhow::anyhow!("reading the access list of {}: {e}{hint}", path.display())
        })?;
        Ok(problem(&owner, dacl.as_deref(), me, others))
    }

    /// `%ProgramData%\Kalzit` and its `kalzit.toml`: others may read, only admins may write.
    pub fn check_admin_only(path: &Path) -> Result<()> {
        check(path, Others::ReadOnly, None)
    }

    /// A state file in the (already checked) data directory: nobody else may read or write it.
    /// The fix is to let it take the directory's entries again.
    pub fn check_file(path: &Path, data_dir: &Path) -> Result<()> {
        let me = current_user().map_err(|e| anyhow::anyhow!("reading the account Kalzit runs as: {e}"))?;
        let Some(problem) = find_problem(path, &me, Others::NoAccess, Some(data_dir))? else { return Ok(()) };
        bail!(
            "{p} is not private enough: {problem}. From an elevated prompt, run \
             `icacls \"{p}\" /setowner *{ADMINISTRATORS}` and `icacls \"{p}\" /reset`, so it takes the \
             entries of the data directory again",
            p = path.display(),
        )
    }

    /// Tests: `dir` as the installer makes the data folder (Administrators and the service, owned
    /// by Administrators), and the service's SID. `None` without elevation, which cannot give a
    /// folder to Administrators.
    #[cfg(test)]
    pub fn service_folder(dir: &Path) -> Option<String> {
        let sid = crate::service::service_sid(crate::service::SERVICE_NAME);
        create_dir(dir, DIR_SDDL).unwrap();
        set_owner_administrators(dir).ok()?;
        restrict(dir, &format!("D:P(A;OICI;FA;;;BA)(A;OICI;FA;;;{sid})")).unwrap();
        Some(sid)
    }

    /// Tests: `path` is open to `sid` in full, and to nobody else but SYSTEM and Administrators.
    #[cfg(test)]
    pub fn assert_private_for(path: &Path, sid: &str) {
        let (_, dacl) = read(path).unwrap();
        let dacl = dacl.unwrap();
        assert!(
            dacl.contains(&Entry { sid: sid.into(), mask: FULL }),
            "{} is closed to {sid}: {dacl:?}",
            path.display()
        );
        assert_eq!(problem(ADMINISTRATORS, Some(&dacl), sid, Others::NoAccess), None, "{}", path.display());
    }

    /// The DACL of a file or directory as SDDL (tests check what was set).
    #[cfg(test)]
    pub fn dacl_sddl(path: &Path) -> std::io::Result<String> {
        use windows::Win32::Security::Authorization::ConvertSecurityDescriptorToStringSecurityDescriptorW;
        use windows::Win32::Security::GetFileSecurityW;
        let name = HSTRING::from(path.as_os_str());
        let mut needed = 0u32;
        // SAFETY: a size query with no buffer.
        let _ = unsafe { GetFileSecurityW(&name, DACL_SECURITY_INFORMATION.0, None, 0, &mut needed) };
        let mut buffer = vec![0u8; needed as usize];
        let sd = PSECURITY_DESCRIPTOR(buffer.as_mut_ptr().cast());
        // SAFETY: `buffer` holds `needed` bytes for the descriptor.
        if !unsafe { GetFileSecurityW(&name, DACL_SECURITY_INFORMATION.0, Some(sd), needed, &mut needed) }.as_bool() {
            return Err(std::io::Error::last_os_error());
        }
        let mut text = PWSTR::null();
        // SAFETY: `sd` is the descriptor read above; `text` receives a LocalAlloc'ed string.
        unsafe {
            ConvertSecurityDescriptorToStringSecurityDescriptorW(
                sd,
                SDDL_REVISION_1,
                DACL_SECURITY_INFORMATION,
                &mut text,
                None,
            )
        }
        .map_err(std::io::Error::other)?;
        // SAFETY: the conversion returned a NUL-terminated wide string, freed right after.
        let sddl = unsafe { text.to_string() }.map_err(std::io::Error::other);
        unsafe { LocalFree(Some(HLOCAL(text.0.cast()))) };
        sddl
    }

    /// The ACEs of an SDDL DACL as (flags, rights, trustee).
    #[cfg(test)]
    pub fn aces(sddl: &str) -> Vec<(String, String, String)> {
        let dacl = sddl.split("D:").nth(1).unwrap_or_default();
        dacl.split(['(', ')'])
            .filter(|a| a.starts_with("A;"))
            .map(|a| {
                let parts: Vec<&str> = a.split(';').collect();
                (parts[1].to_string(), parts[2].to_string(), parts[5].to_string())
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_plugin_folder_must_be_kalzits_own() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("plugins");
        // Missing, empty and with only Kalzit's subfolders: accepted.
        check_plugins_dir_own(&dir).unwrap();
        std::fs::create_dir(&dir).unwrap();
        check_plugins_dir_own(&dir).unwrap();
        for sub in PLUGIN_SUBFOLDERS {
            std::fs::create_dir(dir.join(sub)).unwrap();
        }
        check_plugins_dir_own(&dir).unwrap();
        // Files Explorer or Finder create on their own, in any case: accepted.
        for file in ["desktop.ini", "THUMBS.DB", ".DS_Store"] {
            std::fs::write(dir.join(file), "x").unwrap();
        }
        check_plugins_dir_own(&dir).unwrap();
        for file in ["desktop.ini", "THUMBS.DB", ".DS_Store"] {
            std::fs::remove_file(dir.join(file)).unwrap();
        }
        // The same names as folders are not such files.
        std::fs::create_dir(dir.join(".DS_Store")).unwrap();
        assert!(check_plugins_dir_own(&dir).is_err());
        std::fs::remove_dir(dir.join(".DS_Store")).unwrap();
        // A general folder with other files or folders: refused, naming the entry.
        std::fs::write(dir.join("notes.txt"), "x").unwrap();
        let err = check_plugins_dir_own(&dir).unwrap_err().to_string();
        assert!(err.contains("notes.txt") && err.contains("not Kalzit's"), "{err}");
        std::fs::remove_file(dir.join("notes.txt")).unwrap();
        std::fs::create_dir(dir.join("tools")).unwrap();
        assert!(check_plugins_dir_own(&dir).is_err());
        // One of Kalzit's names as a file is not Kalzit's subfolder.
        let other = root.path().join("other");
        std::fs::create_dir(&other).unwrap();
        std::fs::write(other.join("packages"), "x").unwrap();
        assert!(check_plugins_dir_own(&other).is_err());
        // A file in place of the folder: the clear error.
        let file = root.path().join("file");
        std::fs::write(&file, "x").unwrap();
        let err = check_plugins_dir_own(&file).unwrap_err().to_string();
        assert!(err.contains("not a folder"), "{err}");
    }

    /// A configured folder that holds only files a file browser left and empty subfolders of
    /// Kalzit's own still takes the move; one with a plugin in it leaves the old folder behind.
    #[test]
    fn a_folder_with_only_system_files_and_empty_subfolders_takes_the_move() {
        let root = tempfile::tempdir().unwrap();
        let old = root.path().join("data").join("plugins");
        std::fs::create_dir_all(old.join("packages").join("a")).unwrap();
        std::fs::write(old.join("packages").join("a").join("plugin.js"), "x").unwrap();
        let new = root.path().join("plugins");
        std::fs::create_dir_all(new.join("run")).unwrap();
        std::fs::create_dir(new.join("uploads")).unwrap();
        std::fs::write(new.join("desktop.ini"), "x").unwrap();
        std::fs::write(new.join(".DS_Store"), "x").unwrap();
        assert_eq!(move_plugins(&old, &new).unwrap(), PluginsMove::Moved);
        assert!(!old.exists());
        assert!(new.join("packages").join("a").join("plugin.js").is_file());
        assert!(!new.join("desktop.ini").exists() && !new.join("run").exists());

        // An old folder with only such entries has nothing to move.
        let old2 = root.path().join("data2").join("plugins");
        std::fs::create_dir_all(old2.join("packages")).unwrap();
        std::fs::write(old2.join("Thumbs.db"), "x").unwrap();
        let new2 = root.path().join("plugins2");
        assert_eq!(move_plugins(&old2, &new2).unwrap(), PluginsMove::Nothing);

        // A subfolder with a plugin in it counts: both hold plugins, the old one stays.
        let old3 = root.path().join("data3").join("plugins");
        std::fs::create_dir_all(old3.join("packages").join("b")).unwrap();
        let new3 = root.path().join("plugins3");
        std::fs::create_dir_all(new3.join("packages").join("c")).unwrap();
        assert_eq!(move_plugins(&old3, &new3).unwrap(), PluginsMove::LeftBehind(old3.clone()));
        assert!(old3.join("packages").join("b").is_dir());
    }

    /// A link as the plugin folder is refused with the clear error before anything moves; the old
    /// folder stays where it is.
    #[cfg(unix)]
    #[test]
    fn a_link_as_the_plugin_folder_is_refused_before_the_move() {
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("target");
        std::fs::create_dir(&target).unwrap();
        let link = root.path().join("plugins-link");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let err = check_plugins_dir_own(&link).unwrap_err().to_string();
        assert!(err.contains("is a link"), "{err}");
        let file_link = root.path().join("file-link");
        std::fs::write(root.path().join("file"), "x").unwrap();
        std::os::unix::fs::symlink(root.path().join("file"), &file_link).unwrap();
        let err = check_plugins_dir_own(&file_link).unwrap_err().to_string();
        assert!(err.contains("is a link"), "{err}");
    }

    use super::*;

    #[test]
    fn a_missing_directory_is_created() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("nested").join("data");
        prepare_with(&dir, None).unwrap();
        assert!(dir.is_dir());
        // Nothing is left behind by the write check.
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        // A second start finds it and accepts it.
        prepare_with(&dir, None).unwrap();
    }

    #[test]
    fn a_file_in_place_of_the_directory_is_refused() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("data");
        std::fs::write(&file, b"x").unwrap();
        let err = prepare_with(&file, None).unwrap_err();
        assert!(format!("{err:#}").contains("not a directory"), "{err:#}");
    }

    #[cfg(unix)]
    #[test]
    fn a_new_directory_is_private() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data");
        prepare_with(&dir, None).unwrap();
        assert_eq!(std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777, 0o700);
    }

    #[cfg(unix)]
    #[test]
    fn a_directory_open_to_group_or_others_is_refused() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        for mode in [0o770, 0o707, 0o777, 0o755, 0o750, 0o701] {
            let dir = root.path().join(format!("data-{mode:o}"));
            std::fs::create_dir(&dir).unwrap();
            std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(mode)).unwrap();
            let err = prepare_with(&dir, None).unwrap_err();
            let text = format!("{err:#}");
            assert!(text.contains("open to group or others") && text.contains("chmod 700"), "{mode:o}: {text}");
            assert!(text.contains("StateDirectoryMode=0700"), "{text}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_directory_of_another_account_is_refused() {
        let dir = Path::new("/srv/kalzit");
        let err = check_unix(dir, 0o700, 1001, 1002).unwrap_err();
        assert!(format!("{err:#}").contains("belongs to uid 1001, but Kalzit runs as uid 1002"), "{err:#}");
        check_unix(dir, 0o40700, 1001, 1001).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_parent_without_create_rights_names_the_install_command() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let locked = root.path().join("locked");
        std::fs::create_dir(&locked).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o500)).unwrap();
        let dir = locked.join("kalzit");
        let result = prepare_with(&dir, None);
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o700)).unwrap();
        // Root may create it anyway; there is nothing to hint then.
        if dir.exists() {
            return;
        }
        let text = format!("{:#}", result.unwrap_err());
        assert!(text.contains("sudo install -d -o") && text.contains("-m 0700"), "{text}");
        assert!(text.contains("StateDirectory=kalzit") && text.contains("StateDirectoryMode=0700"), "{text}");
    }

    #[cfg(windows)]
    #[test]
    fn a_new_directory_gets_a_private_inherited_acl() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data");
        prepare_with(&dir, None).unwrap();
        let sddl = acl::dacl_sddl(&dir).unwrap();
        assert!(sddl.split("D:").nth(1).unwrap_or_default().starts_with('P'), "not protected: {sddl}");
        let aces = acl::aces(&sddl);
        let mut trustees: Vec<&str> = aces.iter().map(|(_, _, t)| t.as_str()).collect();
        trustees.sort_unstable();
        assert_eq!(trustees, ["BA", "OW", "SY"], "{sddl}");
        assert!(aces.iter().all(|(flags, _, _)| flags.contains("OICI")), "not inherited by children: {sddl}");

        // A file created inside has exactly the inherited entries, and the owner can write it.
        let file = dir.join("kalzit.db");
        std::fs::write(&file, b"x").unwrap();
        let file_sddl = acl::dacl_sddl(&file).unwrap();
        let file_aces = acl::aces(&file_sddl);
        let mut trustees: Vec<&str> = file_aces.iter().map(|(_, _, t)| t.as_str()).collect();
        trustees.sort_unstable();
        assert_eq!(trustees, ["BA", "OW", "SY"], "{file_sddl}");
        assert!(file_aces.iter().all(|(flags, _, _)| flags == "ID"), "only inherited entries: {file_sddl}");
    }

    #[cfg(windows)]
    #[test]
    fn an_existing_private_directory_is_accepted_unchanged() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data");
        std::fs::create_dir(&dir).unwrap();
        acl::restrict(&dir, acl::DIR_SDDL).unwrap();
        let before = acl::dacl_sddl(&dir).unwrap();
        prepare_with(&dir, None).unwrap();
        assert_eq!(acl::dacl_sddl(&dir).unwrap(), before);
    }

    #[cfg(windows)]
    #[test]
    fn an_existing_directory_open_to_users_is_refused() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data");
        std::fs::create_dir(&dir).unwrap();
        // Users:(W), as `icacls data /grant Users:(W)` adds it.
        acl::restrict(&dir, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;OW)(A;;0x100116;;;BU)").unwrap();
        let text = format!("{:#}", prepare_with(&dir, None).unwrap_err());
        assert!(text.contains("S-1-5-32-545 may read or write"), "{text}");
        assert!(text.contains("icacls"), "{text}");

        // Read access for Everyone is refused as well.
        acl::restrict(&dir, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;OW)(A;OICI;FR;;;WD)").unwrap();
        let text = format!("{:#}", prepare_with(&dir, None).unwrap_err());
        assert!(text.contains("S-1-1-0 may read or write"), "{text}");
    }

    #[cfg(windows)]
    #[test]
    fn owners_and_entries_are_judged() {
        use acl::{Entry, Others, problem};
        let me = "S-1-5-80-1";
        let entry = |sid: &str, mask: u32| Entry { sid: sid.into(), mask };
        let private = [entry("S-1-5-18", 0x1f01ff), entry("S-1-5-32-544", 0x1f01ff), entry(me, 0x1f01ff)];
        assert_eq!(problem(me, Some(&private), me, Others::NoAccess), None);
        assert_eq!(problem("S-1-5-32-544", Some(&private), me, Others::NoAccess), None);
        let other_owner = problem("S-1-5-21-9-9-9-1001", Some(&private), me, Others::NoAccess).unwrap();
        assert!(other_owner.contains("owned by S-1-5-21-9-9-9-1001"), "{other_owner}");
        assert!(problem(me, None, me, Others::NoAccess).unwrap().contains("no access list"));
        // Another user, Authenticated Users, an unknown ACE type: all refused.
        for sid in ["S-1-5-21-9-9-9-1001", "S-1-5-11", "(ACE type 5)"] {
            let open = [&private[..], &[entry(sid, 0x1)]].concat();
            assert!(problem(me, Some(&open), me, Others::NoAccess).is_some(), "{sid}");
        }
        // Users reading the configuration folder is fine; writing is not.
        let readable = [&private[..], &[entry("S-1-5-32-545", 0x1200a9)]].concat();
        assert_eq!(problem(me, Some(&readable), me, Others::ReadOnly), None);
        assert!(problem(me, Some(&readable), me, Others::NoAccess).is_some());
        let writable = [&private[..], &[entry("S-1-5-32-545", 0x2)]].concat();
        assert!(problem(me, Some(&writable), me, Others::ReadOnly).unwrap().contains("may write"));
        // Synchronize and read-attributes alone do not count.
        let harmless = [&private[..], &[entry("S-1-1-0", 0x10_0080)]].concat();
        assert_eq!(problem(me, Some(&harmless), me, Others::NoAccess), None);
    }

    #[cfg(windows)]
    #[test]
    fn a_config_folder_writable_by_users_is_refused_without_a_config_file() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("Kalzit");
        std::fs::create_dir(&folder).unwrap();
        // Users may create files and folders, as ProgramData itself allows them.
        acl::restrict(&folder, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;;0x1200ad;;;OW)(A;;0x1200af;;;BU)").unwrap();
        let dir = folder.join("data");
        let text = format!("{:#}", prepare_with(&dir, Some(&folder)).unwrap_err());
        assert!(text.contains("S-1-5-32-545 may write") && text.contains("icacls"), "{text}");
        // Spelled in other case, it is still the same folder.
        let upper = std::path::PathBuf::from(dir.to_string_lossy().to_uppercase());
        let text = format!("{:#}", prepare_with(&upper, Some(&folder)).unwrap_err());
        assert!(text.contains("S-1-5-32-545 may write"), "{text}");
        // Elsewhere, the folder does not matter.
        prepare_with(&root.path().join("other"), Some(&folder)).unwrap();
    }

    #[cfg(windows)]
    fn junction(link: &Path, target: &Path) {
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success(), "mklink /J failed");
    }

    /// A junction can make the data directory look outside `%ProgramData%\Kalzit` (or inside it);
    /// the folder is checked either way.
    #[cfg(windows)]
    #[test]
    fn junctions_do_not_skip_the_config_folder_check() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("Kalzit");
        std::fs::create_dir(&folder).unwrap();
        // Users may do everything, inside as well, so the test needs no elevated token.
        acl::restrict(&folder, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;;0x1200ad;;;OW)(A;OICI;FA;;;BU)").unwrap();
        // Inside as written, outside once resolved.
        let elsewhere = root.path().join("elsewhere");
        std::fs::create_dir(&elsewhere).unwrap();
        junction(&folder.join("data"), &elsewhere);
        let text = format!("{:#}", prepare_with(&folder.join("data").join("store"), Some(&folder)).unwrap_err());
        assert!(text.contains("S-1-5-32-545 may write"), "{text}");
        // Outside as written, inside once resolved.
        std::fs::create_dir(folder.join("real")).unwrap();
        junction(&root.path().join("alias"), &folder.join("real"));
        let text = format!("{:#}", prepare_with(&root.path().join("alias").join("store"), Some(&folder)).unwrap_err());
        assert!(text.contains("S-1-5-32-545 may write"), "{text}");
    }

    /// A configuration folder whose owner entry still holds write-DAC (left from an interrupted
    /// creation) is refused when a non-admin owns it; SYSTEM and Administrators may change the
    /// entries anyway.
    #[cfg(windows)]
    #[test]
    fn a_config_folder_left_with_its_creation_entry_is_refused() {
        use acl::{Entry, Others, problem};
        let me = "S-1-5-80-1";
        let entry = |sid: &str, mask: u32| Entry { sid: sid.into(), mask };
        let left = [
            entry("S-1-5-18", 0x1f01ff),
            entry("S-1-5-32-544", 0x1f01ff),
            entry("S-1-5-32-545", 0x1200a9),
            entry("S-1-3-4", 0x1200ad),
            entry("S-1-3-4", 0x70000),
        ];
        let text = problem(me, Some(&left), me, Others::ReadOnly).unwrap();
        assert!(text.contains("owner entry may still change the access list"), "{text}");
        for admin in ["S-1-5-18", "S-1-5-32-544"] {
            assert_eq!(problem(admin, Some(&left), me, Others::ReadOnly), None, "{admin}");
        }
        assert_eq!(problem(me, Some(&left[..4]), me, Others::ReadOnly), None);
        // The real descriptors: the creation one carries the entry, the final one does not.
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("Kalzit");
        std::fs::create_dir(&folder).unwrap();
        acl::restrict(&folder, &acl::initial_sddl(acl::CONFIG_DIR_SDDL)).unwrap();
        let (_, dacl) = acl::read(&folder).unwrap();
        assert_eq!(problem(me, dacl.as_deref(), me, Others::ReadOnly).map(|_| ()), Some(()));
        acl::restrict(&folder, acl::CONFIG_DIR_SDDL).unwrap();
        let (_, dacl) = acl::read(&folder).unwrap();
        assert_eq!(problem(me, dacl.as_deref(), me, Others::ReadOnly), None);
    }

    /// The creation descriptor lets the creator remove the directory again where neither the
    /// directory nor its parent grants anything to Administrators or the creator, so this fails
    /// without it on an elevated token, too.
    #[cfg(windows)]
    #[test]
    fn the_creation_descriptor_allows_cleanup() {
        let root = tempfile::tempdir().unwrap();
        let parent = root.path().join("Kalzit");
        std::fs::create_dir(&parent).unwrap();
        let dir = parent.join("data");
        std::fs::create_dir(&dir).unwrap();
        acl::restrict(&dir, &acl::initial_sddl("D:P(A;;FA;;;SY)")).unwrap();
        acl::restrict(&parent, "D:P(A;;FA;;;SY)").unwrap();
        let removed = std::fs::remove_dir(&dir);
        // Give the parent back to the owner, so the temporary folder can be cleaned up.
        acl::restrict(&parent, "D:P(A;;FA;;;SY)(A;;FA;;;OW)").unwrap();
        removed.unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn state_files_open_to_others_are_refused() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data");
        prepare_with(&dir, None).unwrap();
        for name in STATE_FILES {
            let file = dir.join(name);
            std::fs::write(&file, b"x").unwrap();
            prepare_with(&dir, None).unwrap();
            // Moved in from a folder where Users could read it.
            acl::restrict(&file, "D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;OW)(A;;FR;;;BU)").unwrap();
            let text = format!("{:#}", prepare_with(&dir, None).unwrap_err());
            assert!(text.contains(name) && text.contains("/reset"), "{name}: {text}");
            std::fs::remove_file(&file).unwrap();
        }
    }

    /// The folders of updates, plugins, certificates and logs are checked at start like the data
    /// directory: one open to Users, or a junction in place of one, stops the start.
    #[cfg(windows)]
    #[test]
    fn state_folders_open_to_others_or_linked_are_refused() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("data");
        prepare_with(&dir, None).unwrap();
        for name in STATE_DIRS {
            let sub = dir.join(name);
            std::fs::create_dir(&sub).unwrap();
            prepare_with(&dir, None).unwrap();
            acl::restrict(&sub, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;OW)(A;OICI;FR;;;BU)").unwrap();
            let text = format!("{:#}", prepare_with(&dir, None).unwrap_err());
            assert!(text.contains(name), "{name}: {text}");
            std::fs::remove_dir(&sub).unwrap();
        }
        let elsewhere = root.path().join("elsewhere");
        std::fs::create_dir(&elsewhere).unwrap();
        junction(&dir.join("plugins"), &elsewhere);
        let text = format!("{:#}", prepare_with(&dir, None).unwrap_err());
        assert!(text.contains("junction"), "{text}");
    }

    #[cfg(windows)]
    #[test]
    fn config_paths_compare_without_case() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("kalzit.toml");
        std::fs::write(&file, "").unwrap();
        let upper_folder = std::path::PathBuf::from(root.path().to_string_lossy().to_uppercase());
        assert!(is_directly_in(&file, &upper_folder));
        assert!(is_directly_in(&root.path().join(".").join("KALZIT.TOML"), root.path()));
        assert!(!is_directly_in(&file, &root.path().join("other")));
        assert!(!is_directly_in(&root.path().join("missing.toml"), root.path()));
    }

    #[cfg(windows)]
    #[test]
    fn a_missing_config_folder_is_created_admin_only() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("Kalzit");
        let dir = folder.join("data");
        prepare_with(&dir, Some(&folder)).unwrap();
        let sddl = acl::dacl_sddl(&folder).unwrap();
        let aces = acl::aces(&sddl);
        let users: Vec<_> = aces.iter().filter(|(_, _, t)| t == "BU").collect();
        assert_eq!(users.len(), 1, "{sddl}");
        assert!(users[0].1 == "0x1200a9", "Users read and execute only: {sddl}");
        // The creating account may add the `data` folder, but not write files or change entries.
        let owner: Vec<_> = aces.iter().filter(|(_, _, t)| t == "OW").collect();
        assert_eq!(owner.len(), 1, "{sddl}");
        assert!(owner[0].0.is_empty() && owner[0].1 == "0x1200ad", "{sddl}");
        acl::check_admin_only(&folder).unwrap();
        let text = format!("{:#}", acl::check(&folder, acl::Others::NoAccess, None).unwrap_err());
        assert!(text.contains("S-1-5-32-545"), "{text}");
        // A writable configuration file is refused. (It lives next to the folder: without an
        // elevated token, the creating account may not write files in the folder, by design.)
        let file = root.path().join("kalzit.toml");
        std::fs::write(&file, "").unwrap();
        acl::restrict(&file, "D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FW;;;BU)").unwrap();
        let text = format!("{:#}", check_admin_only(&file).unwrap_err());
        assert!(text.contains("S-1-5-32-545 may write") && text.contains("icacls"), "{text}");
    }

    #[cfg(windows)]
    #[test]
    fn the_account_of_a_folder_is_the_only_one_with_access() {
        use acl::{Entry, only_account};
        const SERVICE: &str = "S-1-5-80-1-2-3-4-5";
        const PERSON: &str = "S-1-5-21-1-2-3-1001";
        const FULL: u32 = 0x1f_01ff;
        let e = |sid: &str, mask: u32| Entry { sid: sid.into(), mask };
        let account = |owner: &str, dacl: &[Entry]| only_account(owner, Some(dacl));
        let admins = [e(acl::SYSTEM, FULL), e(acl::ADMINISTRATORS, FULL), e(acl::OWNER_RIGHTS, FULL)];
        // As the installer makes it, and as a first start does.
        let installed = [e(acl::ADMINISTRATORS, FULL), e(SERVICE, FULL)];
        assert_eq!(account(acl::ADMINISTRATORS, &installed).as_deref(), Some(SERVICE));
        assert_eq!(account(PERSON, &admins).as_deref(), Some(PERSON));
        assert_eq!(account(acl::ADMINISTRATORS, &admins), None);
        // The sandbox's grants are nobody's account.
        let plugin = [e(SERVICE, FULL), e("S-1-9-1-2-3-4", 0x1200a9), e("S-1-15-2-1", 0x1200a9)];
        assert_eq!(account(acl::ADMINISTRATORS, &plugin).as_deref(), Some(SERVICE));
        // Several accounts, one that may only read, a person with only an entry, an owner without
        // access, no access list: none is Kalzit's.
        assert_eq!(account(PERSON, &installed), None);
        assert_eq!(account(acl::ADMINISTRATORS, &[e(SERVICE, FULL), e("S-1-5-32-545", 0x1200a9)]), None);
        assert_eq!(account(acl::ADMINISTRATORS, &[e(SERVICE, 0x1200a9)]), None);
        assert_eq!(account(acl::ADMINISTRATORS, &[e(PERSON, FULL)]), None);
        assert_eq!(account(PERSON, &admins[..2]), None);
        assert_eq!(only_account(PERSON, None), None);
    }

    /// A key or a plugin folder that an administrator's command writes in the
    /// service's data folder stays open to the service; a group never gets in that way.
    #[cfg(windows)]
    #[test]
    fn what_an_administrator_writes_stays_open_to_the_service() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        let Some(sid) = acl::service_folder(&data) else { return };
        assert_eq!(acl::folder_account(&data).unwrap().as_deref(), Some(sid.as_str()));
        let file = data.join("secret");
        drop(acl::create_file(&file, &acl::private_file_sddl(&data).unwrap()).unwrap());
        acl::assert_private_for(&file, &sid);
        // Also a folder outside the data directory, and what is copied into it.
        let plugins = root.path().join("plugins");
        create_private_dir(&plugins, &data).unwrap();
        std::fs::write(plugins.join("plugin.js"), "x").unwrap();
        acl::assert_private_for(&plugins, &sid);
        acl::assert_private_for(&plugins.join("plugin.js"), &sid);
        for group in ["BU", "AU", "WD", "S-1-5-80-0"] {
            acl::restrict(&data, &format!("D:P(A;OICI;FA;;;BA)(A;OICI;FA;;;{group})")).unwrap();
            assert_eq!(acl::folder_account(&data).unwrap(), None, "{group}");
            assert_eq!(acl::private_file_sddl(&data).unwrap(), acl::FILE_SDDL);
        }
    }

    /// Nobody gets into a key by an entry that leaves it open whose the folder is.
    #[cfg(windows)]
    #[test]
    fn an_uncertain_account_is_not_named_but_reported() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        let Some(sid) = acl::service_folder(&data) else { return };
        let me = acl::current_user().unwrap();
        let folder = |entries: &str| {
            acl::restrict(&data, &format!("D:P{entries}(A;OICI;FA;;;BA)")).unwrap();
            acl::folder_account(&data).unwrap()
        };
        // A person with full access in a folder of Administrators, as with Kalzit run as SYSTEM.
        assert_eq!(folder(&format!("(A;OICI;FA;;;{me})")), None);
        // A denying entry; full access only for what is created inside.
        assert_eq!(folder(&format!("(D;;0x2;;;BU)(A;OICI;FA;;;{sid})")), None);
        assert_eq!(folder(&format!("(A;OICIIO;FA;;;{sid})")), None);
        // An account Windows does not know (its domain controller is away): a warning, no entry.
        let stranger = "S-1-5-21-1-2-3-1001";
        assert_eq!(folder(&format!("(A;OICI;FA;;;{stranger})")), None);
        let key = data.join("key");
        drop(acl::create_file(&key, &acl::private_file_sddl(&data).unwrap()).unwrap());
        let [line] = &acl::access_report(&key, &data)[..] else { panic!("one line per account") };
        let command = format!("`icacls \"{}\" /grant \"*{stranger}:F\"`", key.display());
        assert!(line.starts_with("warning: ") && line.contains(&command), "{line}");
        // The service: open, and closed again in one file of a folder.
        acl::restrict(&data, &format!("D:P(A;OICI;FA;;;BA)(A;OICI;FA;;;{sid})")).unwrap();
        let plugins = data.join("plugins");
        create_private_dir(&plugins, &data).unwrap();
        std::fs::write(plugins.join("a.js"), "x").unwrap();
        let [line] = &acl::access_report(&plugins, &data)[..] else { panic!("one line per account") };
        assert!(line.contains(&sid) && !line.contains("warning"), "{line}");
        acl::restrict(&plugins.join("a.js"), acl::FILE_SDDL).unwrap();
        let [line] = &acl::access_report(&plugins, &data)[..] else { panic!("one line per account") };
        assert!(line.starts_with("warning: ") && line.contains("a.js"), "{line}");
        // A group gets no command.
        acl::restrict(&data, "D:P(A;OICI;FA;;;BA)(A;OICI;FA;;;BU)").unwrap();
        let [line] = &acl::access_report(&key, &data)[..] else { panic!("one line per account") };
        assert!(line.starts_with("warning: ") && !line.contains("icacls"), "{line}");
    }

    #[cfg(windows)]
    #[test]
    fn a_file_closed_to_kalzit_names_the_command_that_opens_it() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        prepare_with(&data, None).unwrap();
        let me = acl::current_user().unwrap();
        // Windows turns the owner entry off when the owner changes, so it is set again: the folder is
        // then as its owner makes it without elevation, also when this test runs elevated.
        acl::set_owner(&data, &me).unwrap();
        acl::restrict(&data, acl::DIR_SDDL).unwrap();
        let file = data.join("secrets.key.dpapi");
        std::fs::write(&file, "x").unwrap();
        std::fs::create_dir_all(data.join("plugins")).unwrap();
        let denied = std::io::Error::from_raw_os_error(5);
        let text = acl::denied_hint(&file, &data, &denied);
        assert!(text.contains(&format!("`icacls \"{}\" /grant \"*{me}:F\"`", file.display())), "{text}");
        let text = acl::denied_hint(&data.join("plugins"), &data, &denied);
        assert!(text.contains(&format!("/grant \"*{me}:(OI)(CI)F\"`")), "{text}");
        assert_eq!(acl::denied_hint(&file, &data, &std::io::Error::from_raw_os_error(2)), "");
        // Not for the folder itself, something outside, or through a junction.
        let outside = root.path().join("outside");
        std::fs::create_dir(&outside).unwrap();
        std::fs::write(outside.join("file"), "x").unwrap();
        let link = data.join("link");
        let made = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&link).arg(&outside).output();
        assert!(made.unwrap().status.success());
        for path in [&data, &outside, &link, &link.join("file")] {
            let text = acl::denied_hint(path, &data, &denied);
            assert!(!text.contains("icacls"), "{}: {text}", path.display());
        }
    }

    /// `kalzit serve` typed by someone on a computer where Kalzit is a service: no command that
    /// would open the service's folder to that person.
    #[cfg(windows)]
    #[test]
    fn the_folder_of_another_account_names_no_command() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        let Some(_) = acl::service_folder(&data) else { return };
        let file = data.join("secrets.key.dpapi");
        std::fs::write(&file, "x").unwrap();
        for path in [&data, &file] {
            let text = acl::denied_hint(path, &data, &std::io::Error::from_raw_os_error(5));
            assert!(text.contains("belongs to another account") && !text.contains("icacls"), "{text}");
        }
    }
}
