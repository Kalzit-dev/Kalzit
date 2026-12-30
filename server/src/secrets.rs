//! Encrypted secrets: passwords, tokens and keys of data sources and AI providers (whose owner in
//! the associated data is `ai-provider:<id>`, so it never matches a data source). Each value is encrypted with
//! AES-256-GCM under a random 96-bit nonce, with the data source id and field name as associated
//! data, so a blob copied to another source or field fails to decrypt. Each blob records the id
//! of the key that encrypted it. The ACME account and certificates are encrypted the same way, as
//! files in the data directory's `acme` folder (`acme::store`), with `acme` as their owner.
//!
//! The key (32 random bytes) comes from, in this order: `KALZIT_SECRETS_KEY` (base64), the systemd
//! credential `kalzit-secrets-key` (Linux), a key file protected with DPAPI in machine scope
//! (Windows), and as a last resort `secrets.key` with mode 0600 in the data directory, with a
//! warning in the log. Database backups need the key; without it the secrets are lost and must be
//! entered again. `kalzit secrets rotate` re-encrypts every blob with a new key.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::path::{Path, PathBuf};

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use anyhow::{Context, Result, bail};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::config::Config;
#[cfg(windows)]
use crate::data_dir::acl;

pub const KEY_ENV: &str = "KALZIT_SECRETS_KEY";
/// The new key for `kalzit secrets rotate` when the current one comes from the environment or a
/// systemd credential, which Kalzit cannot replace itself.
pub const NEW_KEY_ENV: &str = "KALZIT_SECRETS_NEW_KEY";
/// The same new key as a systemd credential, so it stays out of the environment of the command
/// (`systemd-run -p LoadCredential=kalzit-secrets-new-key:<file>`).
const NEW_KEY_CREDENTIAL: &str = "kalzit-secrets-new-key";
/// The previous key, readable next to an external key: the server decrypts with both, and
/// `kalzit secrets rotate` moves every blob from it to the current key.
pub const OLD_KEY_ENV: &str = "KALZIT_SECRETS_OLD_KEY";
/// Held shared by every running server and exclusively by `kalzit secrets rotate`, so a rotation
/// never runs while a server could still encrypt with the old key.
pub const LOCK_FILE: &str = "secrets.lock";
const SYSTEMD_CREDENTIAL: &str = "kalzit-secrets-key";
pub const KEY_FILE: &str = "secrets.key";
/// How to run a command with the key of a deb or rpm install, which keeps it in the system
/// credential store (deploy/linux/scripts/postinstall.sh) for the service alone: as the service
/// user, with the service's credentials (the database URL too) and its umask, so every file the
/// command writes in the data directory keeps the service's owner and mode.
const PACKAGE_RUN: &str = "sudo systemd-run --pipe --wait --uid=kalzit --gid=kalzit -p UMask=0077 \
     -p ImportCredential=kalzit-secrets-key -p ImportCredential=kalzit-database-url \
     /usr/bin/kalzit --config /etc/kalzit/kalzit.toml <command>";
#[cfg(windows)]
pub const DPAPI_KEY_FILE: &str = "secrets.key.dpapi";
/// A key written by an interrupted rotation. While it exists, both keys are loaded, so blobs
/// already re-encrypted stay readable and the next `rotate` run resumes with the same key.
const PENDING_SUFFIX: &str = ".next";
const KEY_BYTES: usize = 32;
/// Versioned prefix of the associated data, so a future format cannot be confused with this one.
const AAD_PREFIX: &[u8] = b"kalzit:datasource-secret:v1\0";

/// One AES-256 key and its id (a SHA-256 fingerprint, never the key itself).
pub struct SecretKey {
    id: String,
    cipher: Aes256Gcm,
    /// A key derived for signing (`Keyring::sign`), never used for encryption.
    signing: Zeroizing<[u8; 32]>,
}

impl fmt::Debug for SecretKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SecretKey").field("id", &self.id).finish_non_exhaustive()
    }
}

impl SecretKey {
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        if bytes.len() != KEY_BYTES {
            bail!("the secrets key must be {KEY_BYTES} bytes, not {}", bytes.len());
        }
        let digest = Sha256::new().chain_update(b"kalzit secrets key id\0").chain_update(bytes).finalize();
        let cipher = Aes256Gcm::new_from_slice(bytes).map_err(|_| anyhow::anyhow!("invalid key length"))?;
        let signing =
            Zeroizing::new(Sha256::new().chain_update(b"kalzit signing key\0").chain_update(bytes).finalize().into());
        Ok(Self { id: hex::encode(&digest[..8]), cipher, signing })
    }

    /// A new random key; the raw bytes are returned for storing and wiped when dropped.
    pub fn generate() -> (Self, Zeroizing<Vec<u8>>) {
        let raw = Zeroizing::new(rand::random::<[u8; KEY_BYTES]>().to_vec());
        let key = Self::from_bytes(&raw).expect("generated keys have the right length");
        (key, raw)
    }

    fn from_base64(text: &str) -> Result<(Self, Zeroizing<Vec<u8>>)> {
        let raw = Zeroizing::new(BASE64.decode(text.trim()).context("the secrets key is not valid base64")?);
        Ok((Self::from_bytes(&raw)?, raw))
    }

    pub fn id(&self) -> &str {
        &self.id
    }
}

/// Where the current key came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KeySource {
    Environment,
    SystemdCredential,
    Dpapi,
    File,
}

impl fmt::Display for KeySource {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            KeySource::Environment => KEY_ENV,
            KeySource::SystemdCredential => "the systemd credential kalzit-secrets-key",
            KeySource::Dpapi => "the DPAPI-protected key file",
            KeySource::File => "the key file",
        })
    }
}

/// An encrypted value as stored in `datasource_secrets`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Blob {
    pub key_id: String,
    pub nonce: String,
    pub ciphertext: String,
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum SecretError {
    #[error("encrypted with key {0}, which is not loaded")]
    UnknownKey(String),
    #[error("cannot be decrypted (damaged, or stored for another data source or field)")]
    Undecryptable,
}

/// The current key, plus a pending one while a rotation is unfinished (or the old external key).
pub struct Keyring {
    current: SecretKey,
    others: Vec<SecretKey>,
    source: KeySource,
    /// The server's shared hold on `LOCK_FILE`, kept for the keyring's lifetime.
    _lock: Option<std::fs::File>,
}

impl fmt::Debug for Keyring {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Keyring").field("current", &self.current.id).field("source", &self.source).finish()
    }
}

impl Keyring {
    /// The server's keyring: holds the rotation lock shared, and creates the key file on first
    /// start, but only while no secret is stored (a missing key with stored secrets is an error,
    /// not a reason to start over with a new key).
    pub async fn load_for_server(data_dir: &Path, db: &sqlx::AnyPool) -> Result<Self> {
        let lock = open_lock(data_dir)?;
        match lock.try_lock_shared() {
            Ok(()) => {}
            Err(std::fs::TryLockError::WouldBlock) => {
                bail!("`kalzit secrets rotate` is running; start the server when it is done")
            }
            Err(std::fs::TryLockError::Error(e)) => return Err(e).context("locking the secrets key"),
        }
        let stored = stored_keys(db, data_dir).await?;
        let needs = stored.needs_its_key();
        let ring = Self::load_env(data_dir, needs.is_empty());
        let mut ring = if needs.is_empty() {
            ring?
        } else {
            ring.with_context(|| format!("stored secrets need their secrets key ({})", needs.join(", ")))?
        };
        ring._lock = Some(lock);
        let foreign = |ids: &BTreeSet<String>| ids.iter().filter(|id| !ring.knows(id)).cloned().collect::<Vec<_>>();
        for e in &stored.unreadable {
            tracing::warn!("which secrets key an ACME file needs cannot be checked: {e:#}");
        }
        for lost in stored.spare.iter().filter(|(_, ids)| !foreign(ids).is_empty()).map(|(lost, _)| lost) {
            tracing::warn!("some short-lived values were encrypted with a secrets key that is not loaded: {lost}");
        }
        for (what, ids) in stored.keys.iter().map(|(what, ids)| (what, foreign(ids))).filter(|(_, i)| !i.is_empty()) {
            tracing::warn!(
                "stored secrets use keys {ids:?}, which are not loaded (current key {}): {what}. They do not work \
                 until they are entered again or the old key is set as {OLD_KEY_ENV}",
                ring.current.id
            );
        }
        Ok(ring)
    }

    /// Loads the key from the first source that has one. A key file is created only when
    /// `may_create`; `kalzit secrets rotate` never creates one.
    pub fn load(data_dir: &Path) -> Result<Self> {
        Self::load_env(data_dir, false)
    }

    fn load_env(data_dir: &Path, may_create: bool) -> Result<Self> {
        let var = |name: &str| std::env::var(name).ok().filter(|v| !v.trim().is_empty());
        let credentials = std::env::var_os("CREDENTIALS_DIRECTORY").map(PathBuf::from);
        let env_key = var(KEY_ENV).map(Zeroizing::new);
        let old_key = var(OLD_KEY_ENV).map(Zeroizing::new);
        Self::load_from(
            env_key.as_deref().map(String::as_str),
            old_key.as_deref().map(String::as_str),
            credentials.as_deref(),
            data_dir,
            may_create,
        )
    }

    fn load_from(
        env_key: Option<&str>,
        old_key: Option<&str>,
        credentials_dir: Option<&Path>,
        data_dir: &Path,
        may_create: bool,
    ) -> Result<Self> {
        let mut ring = Self::load_current(env_key, credentials_dir, data_dir, may_create)?;
        if let Some(text) = old_key {
            if !matches!(ring.source, KeySource::Environment | KeySource::SystemdCredential) {
                bail!("{OLD_KEY_ENV} is only used next to {KEY_ENV} or a systemd credential");
            }
            let (old, _) = SecretKey::from_base64(text).with_context(|| format!("reading {OLD_KEY_ENV}"))?;
            if old.id != ring.current.id {
                ring.others.push(old);
            }
        }
        Ok(ring)
    }

    fn load_current(
        env_key: Option<&str>,
        credentials_dir: Option<&Path>,
        data_dir: &Path,
        may_create: bool,
    ) -> Result<Self> {
        if let Some(text) = env_key {
            let (key, _) = SecretKey::from_base64(text).with_context(|| format!("reading {KEY_ENV}"))?;
            return Ok(Self { current: key, others: Vec::new(), source: KeySource::Environment, _lock: None });
        }
        if let Some(path) = credentials_dir.map(|d| d.join(SYSTEMD_CREDENTIAL)).filter(|p| p.is_file()) {
            let raw = Zeroizing::new(std::fs::read(&path).with_context(|| format!("reading {}", path.display()))?);
            // `systemd-creds encrypt` keeps the bytes as given: accept raw key bytes or base64.
            let key = if raw.len() == KEY_BYTES {
                SecretKey::from_bytes(&raw)?
            } else {
                let text =
                    std::str::from_utf8(&raw).context("the systemd credential is neither 32 bytes nor base64")?;
                SecretKey::from_base64(text)?.0
            };
            return Ok(Self { current: key, others: Vec::new(), source: KeySource::SystemdCredential, _lock: None });
        }
        let store = KeyFile::for_data_dir(data_dir)?;
        let current = match store.read(&store.path)? {
            Some(key) => key,
            None if !may_create => bail!(
                "no secrets key at {}. Put the key file back (no backup of Kalzit contains it) or set {KEY_ENV} to \
                 the same key. If the key is lost, set {KEY_ENV} to a new one (base64 of 32 random bytes) and enter \
                 the stored secrets again{}",
                store.path.display(),
                package_key_hint().map(|hint| format!(". {hint}")).unwrap_or_default()
            ),
            None => {
                let (key, raw) = SecretKey::generate();
                store.write(&store.path, &raw)?;
                tracing::info!("created a new secrets key in {}", store.path.display());
                key
            }
        };
        if store.source == KeySource::File {
            tracing::warn!(
                "the secrets key is stored without OS protection in {}; set {KEY_ENV} or use a systemd \
                 credential (kalzit-secrets-key) instead",
                store.path.display()
            );
        }
        let mut others = Vec::new();
        if let Some(pending) = store.read(&store.pending_path())? {
            tracing::warn!("an earlier `kalzit secrets rotate` did not finish; run it again to complete it");
            others.push(pending);
        }
        Ok(Self { current, others, source: store.source, _lock: None })
    }

    /// A keyring with just this key, for tests and tools.
    pub fn from_key(key: SecretKey) -> Self {
        Self { current: key, others: Vec::new(), source: KeySource::Environment, _lock: None }
    }

    pub fn current_id(&self) -> &str {
        &self.current.id
    }

    /// The key new values are encrypted with.
    pub(crate) fn current_key(&self) -> &SecretKey {
        &self.current
    }

    pub fn source(&self) -> KeySource {
        self.source
    }

    /// Whether a key with this id is loaded (`kalzit db copy` checks the stored key ids).
    pub fn knows(&self, id: &str) -> bool {
        self.key(id).is_some()
    }

    fn key(&self, id: &str) -> Option<&SecretKey> {
        std::iter::once(&self.current).chain(&self.others).find(|k| k.id == id)
    }

    pub fn encrypt(&self, datasource_id: &str, field: &str, plaintext: &str) -> Blob {
        encrypt_with(&self.current, datasource_id, field, plaintext)
    }

    pub fn decrypt(&self, datasource_id: &str, field: &str, blob: &Blob) -> Result<Zeroizing<String>, SecretError> {
        let key = self.key(&blob.key_id).ok_or_else(|| SecretError::UnknownKey(blob.key_id.clone()))?;
        decrypt_with(key, datasource_id, field, blob)
    }

    /// HMAC-SHA256 of `data` with the signing key derived from the current key.
    pub fn sign(&self, data: &[u8]) -> [u8; 32] {
        hmac_sha256(&self.current.signing, data)
    }

    /// Whether `mac` signs `data` with any loaded key (also one pending in a rotation), compared
    /// in time that does not depend on where they differ.
    pub fn verify(&self, data: &[u8], mac: &[u8]) -> bool {
        use subtle::ConstantTimeEq;
        std::iter::once(&self.current).chain(&self.others).any(|k| hmac_sha256(&k.signing, data)[..].ct_eq(mac).into())
    }
}

/// HMAC (RFC 2104) with SHA-256 and a 32-byte key.
fn hmac_sha256(key: &[u8; 32], data: &[u8]) -> [u8; 32] {
    let mut inner_pad = [0x36u8; 64];
    let mut outer_pad = [0x5cu8; 64];
    for (i, b) in key.iter().enumerate() {
        inner_pad[i] ^= b;
        outer_pad[i] ^= b;
    }
    let inner = Sha256::new().chain_update(inner_pad).chain_update(data).finalize();
    Sha256::new().chain_update(outer_pad).chain_update(inner).finalize().into()
}

fn aad(datasource_id: &str, field: &str) -> Vec<u8> {
    [AAD_PREFIX, datasource_id.as_bytes(), b"\0", field.as_bytes()].concat()
}

pub(crate) fn encrypt_with(key: &SecretKey, datasource_id: &str, field: &str, plaintext: &str) -> Blob {
    let nonce_bytes: [u8; 12] = rand::random();
    let nonce = Nonce::from(nonce_bytes);
    let aad = aad(datasource_id, field);
    let ciphertext = key
        .cipher
        .encrypt(&nonce, Payload { msg: plaintext.as_bytes(), aad: &aad })
        .expect("AES-GCM encryption of a short value cannot fail");
    Blob { key_id: key.id.clone(), nonce: BASE64.encode(nonce_bytes), ciphertext: BASE64.encode(ciphertext) }
}

fn decrypt_with(
    key: &SecretKey,
    datasource_id: &str,
    field: &str,
    blob: &Blob,
) -> Result<Zeroizing<String>, SecretError> {
    let nonce: [u8; 12] =
        BASE64.decode(&blob.nonce).ok().and_then(|n| n.try_into().ok()).ok_or(SecretError::Undecryptable)?;
    let ciphertext = BASE64.decode(&blob.ciphertext).map_err(|_| SecretError::Undecryptable)?;
    let aad = aad(datasource_id, field);
    let plain = key
        .cipher
        .decrypt(&Nonce::from(nonce), Payload { msg: &ciphertext, aad: &aad })
        .map_err(|_| SecretError::Undecryptable)?;
    String::from_utf8(plain).map(Zeroizing::new).map_err(|_| SecretError::Undecryptable)
}

/// The key file in the data directory: DPAPI-protected on Windows when DPAPI works, otherwise
/// plain base64 with mode 0600.
struct KeyFile {
    path: PathBuf,
    source: KeySource,
}

impl KeyFile {
    fn for_data_dir(data_dir: &Path) -> Result<Self> {
        std::fs::create_dir_all(data_dir).with_context(|| format!("creating {}", data_dir.display()))?;
        let plain = data_dir.join(KEY_FILE);
        #[cfg(windows)]
        {
            let protected = data_dir.join(DPAPI_KEY_FILE);
            // An existing plain file keeps being used: switching would orphan every stored blob.
            if protected.exists() || !plain.exists() {
                match dpapi::protect(b"probe") {
                    Ok(_) => return Ok(Self { path: protected, source: KeySource::Dpapi }),
                    Err(e) if protected.exists() => {
                        return Err(e).with_context(|| format!("DPAPI is not usable for {}", protected.display()));
                    }
                    Err(e) => tracing::warn!("DPAPI is not usable ({e}); falling back to a plain key file"),
                }
            }
        }
        Ok(Self { path: plain, source: KeySource::File })
    }

    fn pending_path(&self) -> PathBuf {
        let mut name = self.path.file_name().unwrap_or_default().to_os_string();
        name.push(PENDING_SUFFIX);
        self.path.with_file_name(name)
    }

    fn read(&self, path: &Path) -> Result<Option<SecretKey>> {
        let bytes = match std::fs::read(path) {
            Ok(b) => Zeroizing::new(b),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            #[cfg(windows)]
            Err(e) => {
                let hint = path.parent().map(|data_dir| acl::denied_hint(path, data_dir, &e)).unwrap_or_default();
                bail!("reading {}: {e}{hint}", path.display())
            }
            #[cfg(not(windows))]
            Err(e) => return Err(e).with_context(|| format!("reading {}", path.display())),
        };
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(path)?.permissions().mode();
            if mode & 0o077 != 0 {
                bail!(
                    "{} can be read by other users (mode {:o}); run `chmod 600 {}` and start again",
                    path.display(),
                    mode & 0o777,
                    path.display()
                );
            }
        }
        let raw = match self.source {
            #[cfg(windows)]
            KeySource::Dpapi => dpapi::unprotect(&bytes).with_context(|| format!("unprotecting {}", path.display()))?,
            _ => {
                let text = std::str::from_utf8(&bytes).with_context(|| format!("{} is not text", path.display()))?;
                Zeroizing::new(BASE64.decode(text.trim()).with_context(|| format!("{} is not base64", path.display()))?)
            }
        };
        SecretKey::from_bytes(&raw).with_context(|| format!("reading {}", path.display())).map(Some)
    }

    fn write(&self, path: &Path, raw: &[u8]) -> Result<()> {
        let content: Zeroizing<Vec<u8>> = match self.source {
            #[cfg(windows)]
            KeySource::Dpapi => Zeroizing::new(dpapi::protect(raw).context("protecting the key with DPAPI")?),
            _ => Zeroizing::new(format!("{}\n", BASE64.encode(raw)).into_bytes()),
        };
        write_private_atomic(path, &content).with_context(|| format!("writing {}", path.display()))
    }

    /// Makes the pending key the current one. The rename replaces the old file atomically, and
    /// the directory is synced so the rename survives a crash.
    fn promote_pending(&self) -> Result<()> {
        std::fs::rename(self.pending_path(), &self.path)
            .with_context(|| format!("replacing {}", self.path.display()))?;
        sync_dir(&self.path).with_context(|| format!("syncing the directory of {}", self.path.display()))
    }
}

/// The keys of every stored secret: of the encrypted columns of the database
/// (`db_copy::ENCRYPTED`) and of the ACME files.
#[derive(Default)]
struct Stored {
    /// By what the secrets belong to.
    keys: BTreeMap<&'static str, BTreeSet<String>>,
    /// Of values nobody has to enter again (`db_copy::Encrypted::spare`), by what is lost without
    /// the key. Expired ones are left out.
    spare: BTreeMap<&'static str, BTreeSet<String>>,
    /// ACME files whose key cannot be read, with their path.
    unreadable: Vec<anyhow::Error>,
}

impl Stored {
    /// What keeps the server from making a new key: everything that needs an existing one, and
    /// files nobody can tell this of.
    fn needs_its_key(&self) -> Vec<String> {
        let unread = self.unreadable.iter().map(|e| format!("perhaps ACME files, which cannot be read: {e:#}"));
        self.keys.keys().map(|what| what.to_string()).chain(unread).collect()
    }
}

async fn stored_keys(db: &sqlx::AnyPool, data_dir: &Path) -> Result<Stored> {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
    let mut stored = Stored::default();
    for e in crate::db_copy::ENCRYPTED {
        let (table, key_id) = (e.table, e.key_id);
        let live = if e.spare.is_some() { format!(" AND expires_at > {now}") } else { String::new() };
        let select = format!("SELECT DISTINCT {key_id} FROM {table} WHERE {key_id} IS NOT NULL{live}");
        let ids: Vec<(String,)> = sqlx::query_as(sqlx::AssertSqlSafe(select))
            .fetch_all(db)
            .await
            .with_context(|| format!("reading the keys of {table}"))?;
        if !ids.is_empty() {
            let kind = match e.spare {
                Some(lost) => stored.spare.entry(lost),
                None => stored.keys.entry(e.what),
            };
            kind.or_default().extend(ids.into_iter().map(|(id,)| id));
        }
    }
    let acme = crate::acme::store::stored_key_ids(db, data_dir).await?;
    if !acme.ids.is_empty() {
        stored.keys.entry("the ACME account and certificates").or_default().extend(acme.ids);
    }
    stored.unreadable = acme.unreadable;
    Ok(stored)
}

fn open_lock(data_dir: &Path) -> Result<std::fs::File> {
    std::fs::create_dir_all(data_dir).with_context(|| format!("creating {}", data_dir.display()))?;
    let path = data_dir.join(LOCK_FILE);
    std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&path)
        .with_context(|| format!("opening {}", path.display()))
}

/// Makes a created or renamed directory entry durable (Unix; Windows has no directory fsync and
/// commits renames with the metadata journal).
fn sync_dir(file: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    if let Some(dir) = file.parent() {
        std::fs::File::open(dir)?.sync_all()?;
    }
    #[cfg(not(unix))]
    let _ = file;
    Ok(())
}

/// Writes through a temporary file and a rename, so a crash never leaves a half-written key. On
/// Unix the file is created with mode 0600; on Windows it gets an ACL for SYSTEM, Administrators,
/// its owner and the account the data directory belongs to (the service's, when an administrator
/// runs `kalzit secrets rotate`), not inherited, set when the file is created.
fn write_private_atomic(path: &Path, content: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = path.with_extension("tmp");
    match std::fs::remove_file(&tmp) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    #[cfg(windows)]
    let mut file = {
        let folder = path.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
        acl::create_file(&tmp, &acl::private_file_sddl(folder)?)?
    };
    #[cfg(not(windows))]
    let mut file = {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        options.open(&tmp)?
    };
    file.write_all(content)?;
    file.sync_all()?;
    drop(file);
    std::fs::rename(&tmp, path)?;
    sync_dir(path)
}

#[cfg(windows)]
mod dpapi {
    //! DPAPI in machine scope: the blob is bound to this computer, so a copied data directory
    //! (or backup) does not carry a usable key.

    use windows::Win32::Foundation::{HLOCAL, LocalFree};
    use windows::Win32::Security::Cryptography::{
        CRYPT_INTEGER_BLOB, CRYPTPROTECT_LOCAL_MACHINE, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
    };
    use windows::core::PCWSTR;
    use zeroize::{Zeroize, Zeroizing};

    const ENTROPY: &[u8] = b"kalzit secrets key";

    fn blob(data: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 }
    }

    /// Copies the output out of the LocalAlloc'ed buffer, wipes it and frees it.
    fn take(out: CRYPT_INTEGER_BLOB) -> Zeroizing<Vec<u8>> {
        // SAFETY: DPAPI returned a buffer of `cbData` bytes at `pbData`, owned by us until freed.
        let data = unsafe { std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize) };
        let copy = Zeroizing::new(data.to_vec());
        data.zeroize();
        // SAFETY: the buffer was allocated by DPAPI with LocalAlloc and is not used afterwards.
        unsafe { LocalFree(Some(HLOCAL(out.pbData.cast()))) };
        copy
    }

    pub fn protect(data: &[u8]) -> std::io::Result<Vec<u8>> {
        let input = blob(data);
        let entropy = blob(ENTROPY);
        let mut out = CRYPT_INTEGER_BLOB::default();
        let flags = CRYPTPROTECT_LOCAL_MACHINE | CRYPTPROTECT_UI_FORBIDDEN;
        // SAFETY: input and entropy point at live slices for the duration of the call.
        unsafe { CryptProtectData(&input, PCWSTR::null(), Some(&entropy), None, None, flags, &mut out) }
            .map_err(std::io::Error::other)?;
        Ok(take(out).to_vec())
    }

    pub fn unprotect(data: &[u8]) -> std::io::Result<Zeroizing<Vec<u8>>> {
        let input = blob(data);
        let entropy = blob(ENTROPY);
        let mut out = CRYPT_INTEGER_BLOB::default();
        // SAFETY: as above.
        unsafe { CryptUnprotectData(&input, None, Some(&entropy), None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out) }
            .map_err(std::io::Error::other)?;
        Ok(take(out))
    }
}

/// A secret field change: absent = keep, `None` (JSON `null`) = remove, `Some` = set.
pub type SecretPatch = BTreeMap<String, Option<Zeroizing<String>>>;

pub async fn apply_patch(
    conn: &mut sqlx::AnyConnection,
    keyring: &Keyring,
    datasource_id: &str,
    patch: &SecretPatch,
) -> Result<(), sqlx::Error> {
    for (field, value) in patch {
        match value {
            None => {
                sqlx::query("DELETE FROM datasource_secrets WHERE datasource_id = $1 AND field = $2")
                    .bind(datasource_id)
                    .bind(field)
                    .execute(&mut *conn)
                    .await?;
            }
            Some(plain) => {
                let blob = keyring.encrypt(datasource_id, field, plain);
                sqlx::query(
                    "INSERT INTO datasource_secrets (datasource_id, field, key_id, nonce, ciphertext) \
                     VALUES ($1, $2, $3, $4, $5) ON CONFLICT (datasource_id, field) DO UPDATE SET \
                     key_id = excluded.key_id, nonce = excluded.nonce, ciphertext = excluded.ciphertext",
                )
                .bind(datasource_id)
                .bind(field)
                .bind(&blob.key_id)
                .bind(&blob.nonce)
                .bind(&blob.ciphertext)
                .execute(&mut *conn)
                .await?;
            }
        }
    }
    Ok(())
}

/// The names of the secret fields that have a value, for `{"set": true}` in the API.
pub async fn set_fields<'e, E: sqlx::Executor<'e, Database = sqlx::Any>>(
    db: E,
    datasource_id: &str,
) -> Result<Vec<String>, sqlx::Error> {
    let rows: Vec<(String,)> =
        sqlx::query_as("SELECT field FROM datasource_secrets WHERE datasource_id = $1 ORDER BY field")
            .bind(datasource_id)
            .fetch_all(db)
            .await?;
    Ok(rows.into_iter().map(|(f,)| f).collect())
}

#[derive(Debug, thiserror::Error)]
pub enum LoadError {
    #[error(transparent)]
    Database(#[from] sqlx::Error),
    #[error("the stored secret {field} {error}; enter it again")]
    Secret { field: String, error: SecretError },
}

/// Every secret of a data source, decrypted. The values are wiped when dropped.
pub async fn load_all(
    db: &sqlx::AnyPool,
    keyring: &Keyring,
    datasource_id: &str,
) -> Result<BTreeMap<String, Zeroizing<String>>, LoadError> {
    let rows: Vec<(String, String, String, String)> =
        sqlx::query_as("SELECT field, key_id, nonce, ciphertext FROM datasource_secrets WHERE datasource_id = $1")
            .bind(datasource_id)
            .fetch_all(db)
            .await?;
    let mut out = BTreeMap::new();
    for (field, key_id, nonce, ciphertext) in rows {
        let blob = Blob { key_id, nonce, ciphertext };
        let value = keyring
            .decrypt(datasource_id, &field, &blob)
            .map_err(|error| LoadError::Secret { field: field.clone(), error })?;
        out.insert(field, value);
    }
    Ok(out)
}

/// What `kalzit secrets rotate` did.
#[derive(Debug)]
pub struct Rotation {
    pub reencrypted: usize,
    /// Open invitations whose link nobody can read any more: its key is not loaded.
    pub links_left_out: usize,
    pub key_id: String,
    pub source: KeySource,
    /// What the administrator still has to do.
    pub next_step: String,
    /// Which account can open the new key file, and a warning when one cannot (Windows).
    pub access: Vec<String>,
}

impl fmt::Display for Rotation {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "re-encrypted {} secrets with key {}; {}; {}",
            self.reencrypted,
            self.key_id,
            left_out(self.links_left_out),
            self.next_step
        )?;
        self.access.iter().try_for_each(|line| write!(f, "\n{line}"))
    }
}

/// Says how many invitation links a rotation left out.
fn left_out(links: usize) -> String {
    let mut text = format!("invitation links left out, whose secrets key is not loaded: {links}");
    if links > 0 {
        text += &format!(" ({})", crate::db_copy::INVITATION_LINKS);
    }
    text
}

/// Re-encrypts every stored secret with a new key. Run it while the server is stopped: a server
/// still holding the old key would encrypt new secrets with it.
///
/// A key from the environment or a systemd credential cannot be replaced by Kalzit, so the new
/// key is read from `KALZIT_SECRETS_NEW_KEY` and the administrator swaps it in afterwards. A key
/// file is replaced here: the new key is first written next to it (`.next`), then the blobs are
/// re-encrypted in one transaction, then the new file replaces the old one. An interrupted run
/// leaves both keys loadable and resumes with the same new key.
pub async fn rotate(config: &Config) -> Result<Rotation> {
    let data_dir = &config.paths.data_dir;
    let _lock = hold_exclusive(data_dir)?;
    // A server takes this one before it looks at an update in progress, whose return would put
    // back a database under the old key.
    let _database = crate::db::InstanceLock::acquire(&config.database_url(), data_dir)?;
    crate::updates::boot::refuse_unfinished(data_dir)?;
    let keyring = Keyring::load(data_dir)?;
    let db = crate::db::connect(&config.database_url(), 1).await?;
    let new_key = match std::env::var(NEW_KEY_ENV).ok().filter(|v| !v.trim().is_empty()) {
        Some(text) => Some(Zeroizing::new(text)),
        None => new_key_credential(std::env::var_os("CREDENTIALS_DIRECTORY").map(PathBuf::from).as_deref())?,
    };
    let rotation = rotate_with(&db, keyring, data_dir, new_key.as_deref().map(String::as_str)).await;
    db.close().await;
    rotation
}

/// The way to the key for a command run outside the service on a deb or rpm install, where the
/// key is a systemd credential only the service gets; `None` elsewhere and inside the service.
pub fn package_key_hint() -> Option<String> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    // The package marker, not the credential: /etc/credstore.encrypted is readable by root only,
    // and the command may run as the service user.
    let marker = Path::new(crate::updates::platform::PACKAGE_MARKER);
    package_key_hint_at(marker, std::env::var_os("CREDENTIALS_DIRECTORY").is_some())
}

fn package_key_hint_at(marker: &Path, has_credentials: bool) -> Option<String> {
    (!has_credentials && marker.is_file()).then(|| {
        format!(
            "this is a package install, whose key is a systemd credential only the service gets; \
             run the command as the kalzit user with it: {PACKAGE_RUN}"
        )
    })
}

/// The new key from the systemd credential `kalzit-secrets-new-key`, as base64; it may hold the
/// raw 32 bytes or base64, like the key itself.
fn new_key_credential(credentials_dir: Option<&Path>) -> Result<Option<Zeroizing<String>>> {
    let Some(path) = credentials_dir.map(|d| d.join(NEW_KEY_CREDENTIAL)).filter(|p| p.is_file()) else {
        return Ok(None);
    };
    let raw = Zeroizing::new(std::fs::read(&path).with_context(|| format!("reading {}", path.display()))?);
    if raw.len() == KEY_BYTES {
        return Ok(Some(Zeroizing::new(BASE64.encode(&*raw))));
    }
    let not_a_key = || format!("the credential {NEW_KEY_CREDENTIAL} is neither 32 bytes nor base64");
    let text = std::str::from_utf8(&raw).with_context(not_a_key)?;
    SecretKey::from_base64(text).with_context(not_a_key)?;
    Ok(Some(Zeroizing::new(text.trim().to_string())))
}

/// Holds the data directory for a command that needs the server stopped (`secrets rotate`,
/// `update apply`): a running server holds the lock shared, so this fails while one runs, and no
/// server starts while the returned file is open.
pub fn hold_exclusive(data_dir: &Path) -> Result<std::fs::File> {
    let lock = open_lock(data_dir)?;
    match lock.try_lock() {
        Ok(()) => Ok(lock),
        Err(std::fs::TryLockError::WouldBlock) => {
            bail!("a Kalzit server is running on this data directory; stop it first")
        }
        Err(std::fs::TryLockError::Error(e)) => Err(e).context("locking the secrets key"),
    }
}

async fn rotate_with(db: &sqlx::AnyPool, keyring: Keyring, data_dir: &Path, new_key: Option<&str>) -> Result<Rotation> {
    let source = keyring.source;
    let store = match source {
        KeySource::Environment | KeySource::SystemdCredential => None,
        KeySource::Dpapi | KeySource::File => Some(KeyFile::for_data_dir(data_dir)?),
    };
    if store.is_none() && new_key.is_none() {
        // The external key is already the new one and OLD_KEY_ENV names the previous key: move
        // every blob to the current key.
        if keyring.others.is_empty() {
            bail!(
                "the secrets key comes from {source}; set {NEW_KEY_ENV} to the new key (base64 of 32 random \
                 bytes) or pass it as the systemd credential {NEW_KEY_CREDENTIAL}, or set {KEY_ENV} to \
                 the new key and {OLD_KEY_ENV} to the old one"
            );
        }
        let (reencrypted, links_left_out) = reencrypt_everything(db, data_dir, &keyring, &keyring.current).await?;
        let next_step = format!("{OLD_KEY_ENV} is no longer needed; remove it");
        let key_id = keyring.current.id.clone();
        return Ok(Rotation { reencrypted, links_left_out, key_id, source, next_step, access: Vec::new() });
    }
    let new = match (&store, new_key) {
        (None, None) => unreachable!("handled above"),
        (None, Some(text)) => SecretKey::from_base64(text).with_context(|| format!("reading {NEW_KEY_ENV}"))?.0,
        (Some(_), Some(_)) => bail!(
            "{NEW_KEY_ENV} and the credential {NEW_KEY_CREDENTIAL} are only used when the key comes from \
             {KEY_ENV} or systemd"
        ),
        (Some(store), None) => {
            let pending = store.pending_path();
            match store.read(&pending)? {
                Some(key) => key,
                None => {
                    let (key, raw) = SecretKey::generate();
                    store.write(&pending, &raw)?;
                    key
                }
            }
        }
    };
    if new.id == keyring.current.id {
        bail!("the new key is the current key");
    }
    // The ACME account and certificate files follow the database; an interrupted run leaves
    // both keys loadable, so files already moved stay readable.
    let (reencrypted, links_left_out) = reencrypt_everything(db, data_dir, &keyring, &new).await?;
    let next_step = match &store {
        Some(store) => {
            store.promote_pending()?;
            "the key file was replaced".to_string()
        }
        None => format!(
            "now replace {source} with the new key ({NEW_KEY_ENV} or the credential {NEW_KEY_CREDENTIAL}) \
             before starting the server"
        ),
    };
    #[cfg(windows)]
    let access = store.as_ref().map(|store| acl::access_report(&store.path, data_dir)).unwrap_or_default();
    #[cfg(not(windows))]
    let access = Vec::new();
    Ok(Rotation { reencrypted, links_left_out, key_id: new.id, source, next_step, access })
}

/// The database and the ACME files. The files are read first: one under a lost key stops the
/// rotation before anything is saved. Answers what `reencrypt_all` does, the files included.
async fn reencrypt_everything(
    db: &sqlx::AnyPool,
    data_dir: &Path,
    keyring: &Keyring,
    new: &SecretKey,
) -> Result<(usize, usize)> {
    let acme = crate::acme::store::reencrypt(data_dir, db, keyring, new).await?;
    let (stored, links_left_out) = reencrypt_all(db, keyring, new).await?;
    let files = acme.save(data_dir, db).await.with_context(|| {
        format!(
            "the secrets in the database have the new key ({}), but not every ACME file does; run the rotation again",
            left_out(links_left_out)
        )
    })?;
    Ok((stored + files, links_left_out))
}

/// Re-encrypts every blob not yet under `new` in one transaction; nothing changes when any blob
/// cannot be decrypted.
/// How many values it re-encrypted, and how many links of open invitations it left out.
async fn reencrypt_all(db: &sqlx::AnyPool, keyring: &Keyring, new: &SecretKey) -> Result<(usize, usize)> {
    let mut tx = crate::db::begin(db).await?;
    let rows: Vec<(String, String, String, String, String)> =
        sqlx::query_as("SELECT datasource_id, field, key_id, nonce, ciphertext FROM datasource_secrets")
            .fetch_all(&mut *tx)
            .await?;
    let mut count = 0;
    for (datasource_id, field, key_id, nonce, ciphertext) in rows {
        if key_id == new.id {
            continue;
        }
        let blob = Blob { key_id, nonce, ciphertext };
        let plain = match keyring.key(&blob.key_id) {
            Some(key) => decrypt_with(key, &datasource_id, &field, &blob),
            None => Err(SecretError::UnknownKey(blob.key_id.clone())),
        }
        .with_context(|| format!("secret {field} of data source {datasource_id}; nothing was changed"))?;
        let fresh = encrypt_with(new, &datasource_id, &field, &plain);
        sqlx::query(
            "UPDATE datasource_secrets SET key_id = $1, nonce = $2, ciphertext = $3 \
             WHERE datasource_id = $4 AND field = $5",
        )
        .bind(&fresh.key_id)
        .bind(&fresh.nonce)
        .bind(&fresh.ciphertext)
        .bind(&datasource_id)
        .bind(&field)
        .execute(&mut *tx)
        .await?;
        count += 1;
    }
    // The keys of AI providers, bound to `ai-provider:<id>` (`ai::store`).
    let rows: Vec<(String, String, String, String, String)> =
        sqlx::query_as("SELECT provider_id, field, key_id, nonce, ciphertext FROM ai_provider_secrets")
            .fetch_all(&mut *tx)
            .await?;
    for (provider_id, field, key_id, nonce, ciphertext) in rows {
        if key_id == new.id {
            continue;
        }
        let owner = crate::ai::store::secret_owner(&provider_id);
        let blob = Blob { key_id, nonce, ciphertext };
        let plain = match keyring.key(&blob.key_id) {
            Some(key) => decrypt_with(key, &owner, &field, &blob),
            None => Err(SecretError::UnknownKey(blob.key_id.clone())),
        }
        .with_context(|| format!("secret {field} of AI provider {provider_id}; nothing was changed"))?;
        let fresh = encrypt_with(new, &owner, &field, &plain);
        sqlx::query(
            "UPDATE ai_provider_secrets SET key_id = $1, nonce = $2, ciphertext = $3 \
             WHERE provider_id = $4 AND field = $5",
        )
        .bind(&fresh.key_id)
        .bind(&fresh.nonce)
        .bind(&fresh.ciphertext)
        .bind(&provider_id)
        .bind(&field)
        .execute(&mut *tx)
        .await?;
        count += 1;
    }
    // The webhook secrets of alerting contact points, bound to `alert-contact-point:<id>`
    // (`alerting::contact_points`).
    let rows: Vec<(String, String, String, String, String)> =
        sqlx::query_as("SELECT contact_point_id, field, key_id, nonce, ciphertext FROM alert_contact_point_secrets")
            .fetch_all(&mut *tx)
            .await?;
    for (contact_point_id, field, key_id, nonce, ciphertext) in rows {
        if key_id == new.id {
            continue;
        }
        let owner = crate::alerting::contact_points::secret_owner(&contact_point_id);
        let blob = Blob { key_id, nonce, ciphertext };
        let plain = match keyring.key(&blob.key_id) {
            Some(key) => decrypt_with(key, &owner, &field, &blob),
            None => Err(SecretError::UnknownKey(blob.key_id.clone())),
        }
        .with_context(|| format!("secret {field} of contact point {contact_point_id}; nothing was changed"))?;
        let fresh = encrypt_with(new, &owner, &field, &plain);
        sqlx::query(
            "UPDATE alert_contact_point_secrets SET key_id = $1, nonce = $2, ciphertext = $3 \
             WHERE contact_point_id = $4 AND field = $5",
        )
        .bind(&fresh.key_id)
        .bind(&fresh.nonce)
        .bind(&fresh.ciphertext)
        .bind(&contact_point_id)
        .bind(&field)
        .execute(&mut *tx)
        .await?;
        count += 1;
    }
    // The secrets of identity providers, bound to `sso-provider:<id>` (`sso::store`). The
    // secrets of test sign-ins live ten minutes and are not carried over.
    let rows: Vec<(String, String, String, String, String)> =
        sqlx::query_as("SELECT provider_id, field, key_id, nonce, ciphertext FROM sso_provider_secrets")
            .fetch_all(&mut *tx)
            .await?;
    for (provider_id, field, key_id, nonce, ciphertext) in rows {
        if key_id == new.id {
            continue;
        }
        let owner = crate::sso::store::secret_owner(&provider_id);
        let blob = Blob { key_id, nonce, ciphertext };
        let plain = match keyring.key(&blob.key_id) {
            Some(key) => decrypt_with(key, &owner, &field, &blob),
            None => Err(SecretError::UnknownKey(blob.key_id.clone())),
        }
        .with_context(|| format!("secret {field} of identity provider {provider_id}; nothing was changed"))?;
        let fresh = encrypt_with(new, &owner, &field, &plain);
        sqlx::query(
            "UPDATE sso_provider_secrets SET key_id = $1, nonce = $2, ciphertext = $3 \
             WHERE provider_id = $4 AND field = $5",
        )
        .bind(&fresh.key_id)
        .bind(&fresh.nonce)
        .bind(&fresh.ciphertext)
        .bind(&provider_id)
        .bind(&field)
        .execute(&mut *tx)
        .await?;
        count += 1;
    }
    sqlx::query("DELETE FROM sso_sign_ins WHERE draft_secret IS NOT NULL").execute(&mut *tx).await?;
    // The keys of authenticator apps, bound to `user:<id>` / `totp` (`auth::second_factor`).
    let rows: Vec<(String, String, String, String)> =
        sqlx::query_as("SELECT user_id, key_id, nonce, ciphertext FROM user_totp").fetch_all(&mut *tx).await?;
    for (user_id, key_id, nonce, ciphertext) in rows {
        if key_id == new.id {
            continue;
        }
        let (owner, field) = crate::auth::second_factor::totp_secret_binding(&user_id);
        let blob = Blob { key_id, nonce, ciphertext };
        let plain = match keyring.key(&blob.key_id) {
            Some(key) => decrypt_with(key, &owner, field, &blob),
            None => Err(SecretError::UnknownKey(blob.key_id.clone())),
        }
        .with_context(|| format!("the authenticator app key of user {user_id}; nothing was changed"))?;
        let fresh = encrypt_with(new, &owner, field, &plain);
        sqlx::query("UPDATE user_totp SET key_id = $1, nonce = $2, ciphertext = $3 WHERE user_id = $4")
            .bind(&fresh.key_id)
            .bind(&fresh.nonce)
            .bind(&fresh.ciphertext)
            .bind(&user_id)
            .execute(&mut *tx)
            .await?;
        count += 1;
    }
    let (mail, links_left_out) = reencrypt_mail(&mut tx, keyring, new).await?;
    crate::db::commit(tx).await?;
    Ok((count + mail, links_left_out))
}

/// The mail server's password (`server_secrets`) and the sealed tokens of pending invitations
/// (`mail::links`). A token whose key is not loaded is only there to show the link again, and the
/// invitation is accepted without it: it goes, and the second number counts it.
async fn reencrypt_mail(tx: &mut sqlx::AnyConnection, keyring: &Keyring, new: &SecretKey) -> Result<(usize, usize)> {
    let (mut count, mut left_out) = (0, 0);
    let rows: Vec<(String, String, String, String, String)> =
        sqlx::query_as("SELECT owner, field, key_id, nonce, ciphertext FROM server_secrets")
            .fetch_all(&mut *tx)
            .await?;
    for (owner, field, key_id, nonce, ciphertext) in rows {
        if key_id == new.id {
            continue;
        }
        let blob = Blob { key_id, nonce, ciphertext };
        let plain = match keyring.key(&blob.key_id) {
            Some(key) => decrypt_with(key, &owner, &field, &blob),
            None => Err(SecretError::UnknownKey(blob.key_id.clone())),
        }
        .with_context(|| format!("server secret {owner}/{field}; nothing was changed"))?;
        let fresh = encrypt_with(new, &owner, &field, &plain);
        sqlx::query(
            "UPDATE server_secrets SET key_id = $1, nonce = $2, ciphertext = $3 WHERE owner = $4 AND field = $5",
        )
        .bind(&fresh.key_id)
        .bind(&fresh.nonce)
        .bind(&fresh.ciphertext)
        .bind(&owner)
        .bind(&field)
        .execute(&mut *tx)
        .await?;
        count += 1;
    }
    // Expired links can no longer be copied: their sealed copies go instead of moving along.
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
    sqlx::query(
        "UPDATE invitations SET token_key_id = NULL, token_nonce = NULL, token_ciphertext = NULL \
         WHERE expires_at <= $1 AND token_key_id IS NOT NULL",
    )
    .bind(now)
    .execute(&mut *tx)
    .await?;
    let rows: Vec<(String, String, String, String)> = sqlx::query_as(
        "SELECT id, token_key_id, token_nonce, token_ciphertext FROM invitations WHERE token_key_id IS NOT NULL",
    )
    .fetch_all(&mut *tx)
    .await?;
    for (id, key_id, nonce, ciphertext) in rows {
        if key_id == new.id {
            continue;
        }
        let owner = crate::mail::links::sealed_owner(&id);
        let field = crate::mail::links::TOKEN_FIELD;
        let blob = Blob { key_id, nonce, ciphertext };
        let Some(key) = keyring.key(&blob.key_id) else {
            sqlx::query(
                "UPDATE invitations SET token_key_id = NULL, token_nonce = NULL, token_ciphertext = NULL WHERE id = $1",
            )
            .bind(&id)
            .execute(&mut *tx)
            .await?;
            left_out += 1;
            continue;
        };
        let plain = decrypt_with(key, &owner, field, &blob)
            .with_context(|| format!("the link of invitation {id}; nothing was changed"))?;
        let fresh = encrypt_with(new, &owner, field, &plain);
        sqlx::query("UPDATE invitations SET token_key_id = $1, token_nonce = $2, token_ciphertext = $3 WHERE id = $4")
            .bind(&fresh.key_id)
            .bind(&fresh.nonce)
            .bind(&fresh.ciphertext)
            .bind(&id)
            .execute(&mut *tx)
            .await?;
        count += 1;
    }
    Ok((count, left_out))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// RFC 4231, test case 2 (a short key is padded with zeros, as here to 32 bytes).
    #[test]
    fn hmac_matches_the_rfc_vector() {
        let mut key = [0u8; 32];
        key[..4].copy_from_slice(b"Jefe");
        assert_eq!(
            hex::encode(hmac_sha256(&key, b"what do ya want for nothing?")),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        let ring = Keyring::from_key(SecretKey::generate().0);
        let mac = ring.sign(b"data");
        assert!(ring.verify(b"data", &mac));
        assert!(!ring.verify(b"datb", &mac));
        assert!(!Keyring::from_key(SecretKey::generate().0).verify(b"data", &mac));
    }

    fn key() -> SecretKey {
        SecretKey::generate().0
    }

    #[test]
    fn round_trip_with_umlauts() {
        let ring = Keyring::from_key(key());
        let blob = ring.encrypt("ds1", "password", "Grün & geheim");
        assert_eq!(blob.key_id, ring.current_id());
        assert!(!blob.ciphertext.contains("geheim"));
        assert_eq!(&*ring.decrypt("ds1", "password", &blob).unwrap(), "Grün & geheim");
        // A fresh nonce every time: the same value never encrypts the same way twice.
        assert_ne!(ring.encrypt("ds1", "password", "x").nonce, ring.encrypt("ds1", "password", "x").nonce);
    }

    #[test]
    fn a_moved_blob_does_not_decrypt() {
        let ring = Keyring::from_key(key());
        let blob = ring.encrypt("ds1", "password", "s3cr3t");
        assert_eq!(ring.decrypt("ds2", "password", &blob).unwrap_err(), SecretError::Undecryptable);
        assert_eq!(ring.decrypt("ds1", "bearerToken", &blob).unwrap_err(), SecretError::Undecryptable);
        // The separator keeps "ds1" + "0password" apart from "ds10" + "password".
        assert_eq!(ring.decrypt("ds10", "assword", &blob).unwrap_err(), SecretError::Undecryptable);
    }

    #[test]
    fn a_wrong_key_does_not_decrypt() {
        let a = Keyring::from_key(key());
        let b = Keyring::from_key(key());
        let blob = a.encrypt("ds1", "password", "s3cr3t");
        assert_eq!(b.decrypt("ds1", "password", &blob).unwrap_err(), SecretError::UnknownKey(blob.key_id.clone()));
        // Even with a forged key id the authentication tag rejects it.
        let forged = Blob { key_id: b.current_id().to_string(), ..blob };
        assert_eq!(b.decrypt("ds1", "password", &forged).unwrap_err(), SecretError::Undecryptable);
        let tampered = Blob { ciphertext: BASE64.encode(b"0123456789abcdefXYZ"), ..a.encrypt("d", "f", "v") };
        assert_eq!(a.decrypt("d", "f", &tampered).unwrap_err(), SecretError::Undecryptable);
    }

    #[test]
    fn key_ids_are_fingerprints() {
        let raw = [7u8; 32];
        let a = SecretKey::from_bytes(&raw).unwrap();
        assert_eq!(a.id(), SecretKey::from_bytes(&raw).unwrap().id());
        assert_eq!(a.id().len(), 16);
        assert!(!a.id().contains(&hex::encode(&raw[..4])));
        assert!(SecretKey::from_bytes(&[1u8; 16]).is_err());
        assert!(format!("{a:?}").contains(a.id()));
    }

    #[test]
    fn the_new_key_can_come_from_a_systemd_credential() {
        let dir = tempfile::tempdir().unwrap();
        assert!(new_key_credential(None).unwrap().is_none());
        assert!(new_key_credential(Some(dir.path())).unwrap().is_none(), "no credential, no key");
        std::fs::write(dir.path().join(NEW_KEY_CREDENTIAL), [6u8; 32]).unwrap();
        let raw = new_key_credential(Some(dir.path())).unwrap().unwrap();
        assert_eq!(raw.as_str(), BASE64.encode([6u8; 32]));
        std::fs::write(dir.path().join(NEW_KEY_CREDENTIAL), format!("{}\n", BASE64.encode([7u8; 32]))).unwrap();
        let text = new_key_credential(Some(dir.path())).unwrap().unwrap();
        assert_eq!(text.as_str(), BASE64.encode([7u8; 32]));
        std::fs::write(dir.path().join(NEW_KEY_CREDENTIAL), "not a key").unwrap();
        let error = new_key_credential(Some(dir.path())).unwrap_err().to_string();
        assert!(error.contains(NEW_KEY_CREDENTIAL), "{error}");
    }

    #[test]
    fn a_package_install_names_the_way_to_its_key() {
        let dir = tempfile::tempdir().unwrap();
        let marker = dir.path().join("package");
        assert_eq!(package_key_hint_at(&marker, false), None, "not a package install, no hint");
        std::fs::write(&marker, b"deb").unwrap();
        let hint = package_key_hint_at(&marker, false).unwrap();
        assert!(hint.contains("systemd-run --pipe --wait --uid=kalzit --gid=kalzit -p UMask=0077"), "{hint}");
        assert!(
            hint.contains("-p ImportCredential=kalzit-secrets-key -p ImportCredential=kalzit-database-url"),
            "{hint}"
        );
        assert!(hint.contains("/usr/bin/kalzit --config /etc/kalzit/kalzit.toml <command>"), "{hint}");
        assert_eq!(package_key_hint_at(&marker, true), None, "the service has the credential already");
    }

    #[test]
    fn sources_are_tried_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let env_key = BASE64.encode([1u8; 32]);
        let creds = tempfile::tempdir().unwrap();
        std::fs::write(creds.path().join(SYSTEMD_CREDENTIAL), [2u8; 32]).unwrap();

        let ring = Keyring::load_from(Some(&env_key), None, Some(creds.path()), dir.path(), true).unwrap();
        assert_eq!(ring.source(), KeySource::Environment);
        assert_eq!(ring.current_id(), SecretKey::from_bytes(&[1u8; 32]).unwrap().id());

        let ring = Keyring::load_from(None, None, Some(creds.path()), dir.path(), true).unwrap();
        assert_eq!(ring.source(), KeySource::SystemdCredential);
        assert_eq!(ring.current_id(), SecretKey::from_bytes(&[2u8; 32]).unwrap().id());
        std::fs::write(creds.path().join(SYSTEMD_CREDENTIAL), format!("{}\n", BASE64.encode([3u8; 32]))).unwrap();
        let ring = Keyring::load_from(None, None, Some(creds.path()), dir.path(), true).unwrap();
        assert_eq!(ring.current_id(), SecretKey::from_bytes(&[3u8; 32]).unwrap().id());

        // Nothing configured: a key file is created once and reused.
        let first = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let again = Keyring::load_from(None, None, Some(Path::new("/nonexistent")), dir.path(), true).unwrap();
        assert_eq!(first.current_id(), again.current_id());
        #[cfg(windows)]
        {
            assert_eq!(first.source(), KeySource::Dpapi);
            let stored = std::fs::read(dir.path().join(DPAPI_KEY_FILE)).unwrap();
            assert!(std::str::from_utf8(&stored).is_err() || !stored.is_ascii(), "DPAPI output is binary");
            assert!(!dir.path().join(KEY_FILE).exists());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(first.source(), KeySource::File);
            let mode = std::fs::metadata(dir.path().join(KEY_FILE)).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }

        assert!(Keyring::load_from(Some("not base64!"), None, None, dir.path(), true).is_err());
        assert!(Keyring::load_from(Some(&BASE64.encode([1u8; 16])), None, None, dir.path(), true).is_err());
    }

    async fn db_with_source(ids: &[&str]) -> sqlx::AnyPool {
        let db = crate::db::connect("sqlite::memory:", 1).await.unwrap();
        sqlx::query("INSERT INTO orgs (id, name, created_at) VALUES ('o', 'O', 0)").execute(&db).await.unwrap();
        for id in ids {
            sqlx::query(
                "INSERT INTO datasources (id, org_id, name, kind, settings, created_at, updated_at) \
                 VALUES ($1, 'o', $1, 'postgres', '{}', 0, 0)",
            )
            .bind(*id)
            .execute(&db)
            .await
            .unwrap();
        }
        db
    }

    #[tokio::test]
    async fn patch_keeps_removes_and_sets() {
        let db = db_with_source(&["ds1"]).await;
        let ring = Keyring::from_key(key());
        let mut conn = db.acquire().await.unwrap();
        let set: SecretPatch = serde_json::from_str(r#"{"password": "eins", "bearerToken": "zwei"}"#).unwrap();
        apply_patch(&mut conn, &ring, "ds1", &set).await.unwrap();
        // `password` omitted keeps it, `bearerToken: null` removes it, a string sets a new value.
        let patch: SecretPatch = serde_json::from_str(r#"{"bearerToken": null, "clientKey": "drei"}"#).unwrap();
        assert_eq!(patch.get("bearerToken"), Some(&None));
        apply_patch(&mut conn, &ring, "ds1", &patch).await.unwrap();
        drop(conn);
        assert_eq!(set_fields(&db, "ds1").await.unwrap(), ["clientKey", "password"]);
        let all = load_all(&db, &ring, "ds1").await.unwrap();
        assert_eq!(all.get("password").map(|v| v.as_str()), Some("eins"));
        assert_eq!(all.get("clientKey").map(|v| v.as_str()), Some("drei"));

        let mut conn = db.acquire().await.unwrap();
        let overwrite: SecretPatch = serde_json::from_str(r#"{"password": "neu"}"#).unwrap();
        apply_patch(&mut conn, &ring, "ds1", &overwrite).await.unwrap();
        drop(conn);
        assert_eq!(load_all(&db, &ring, "ds1").await.unwrap()["password"].as_str(), "neu");
    }

    #[tokio::test]
    async fn a_blob_copied_to_another_source_is_refused() {
        let db = db_with_source(&["ds1", "ds2"]).await;
        let ring = Keyring::from_key(key());
        let mut conn = db.acquire().await.unwrap();
        apply_patch(
            &mut conn,
            &ring,
            "ds1",
            &[("password".to_string(), Some(Zeroizing::new("s3cr3t".to_string())))].into(),
        )
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO datasource_secrets (datasource_id, field, key_id, nonce, ciphertext) \
             SELECT 'ds2', field, key_id, nonce, ciphertext FROM datasource_secrets WHERE datasource_id = 'ds1'",
        )
        .execute(&mut *conn)
        .await
        .unwrap();
        drop(conn);
        let err = load_all(&db, &ring, "ds2").await.unwrap_err();
        assert!(
            matches!(err, LoadError::Secret { ref field, error: SecretError::Undecryptable } if field == "password")
        );
        assert!(!err.to_string().contains("s3cr3t"));
    }

    #[tokio::test]
    async fn rotation_with_a_key_file_replaces_it_and_resumes() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_source(&["ds1", "ds2"]).await;
        let old = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let mut conn = db.acquire().await.unwrap();
        apply_patch(&mut conn, &old, "ds1", &[("password".into(), Some(Zeroizing::new("eins".to_string())))].into())
            .await
            .unwrap();
        apply_patch(&mut conn, &old, "ds2", &[("password".into(), Some(Zeroizing::new("zwei".to_string())))].into())
            .await
            .unwrap();
        drop(conn);

        let rotation =
            rotate_with(&db, Keyring::load_from(None, None, None, dir.path(), true).unwrap(), dir.path(), None)
                .await
                .unwrap();
        assert_eq!(rotation.reencrypted, 2);
        let new = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        assert_eq!(new.current_id(), rotation.key_id);
        assert_ne!(new.current_id(), old.current_id());
        assert_eq!(load_all(&db, &new, "ds2").await.unwrap()["password"].as_str(), "zwei");
        assert!(load_all(&db, &old, "ds1").await.is_err(), "the old key no longer opens anything");

        // An interrupted rotation: the pending key exists and one blob already uses it.
        let store = KeyFile::for_data_dir(dir.path()).unwrap();
        let (next, raw) = SecretKey::generate();
        store.write(&store.pending_path(), &raw).unwrap();
        let both = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        assert_eq!(both.others.len(), 1);
        let mut conn = db.acquire().await.unwrap();
        let resumed = Keyring {
            current: SecretKey::from_bytes(&raw).unwrap(),
            others: Vec::new(),
            source: both.source,
            _lock: None,
        };
        apply_patch(
            &mut conn,
            &resumed,
            "ds1",
            &[("password".into(), Some(Zeroizing::new("eins".to_string())))].into(),
        )
        .await
        .unwrap();
        drop(conn);
        let rotation = rotate_with(&db, both, dir.path(), None).await.unwrap();
        assert_eq!((rotation.reencrypted, rotation.key_id.as_str()), (1, next.id()));
        let after = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        assert_eq!(after.current_id(), next.id());
        assert!(after.others.is_empty(), "the pending file became the key file");
        assert_eq!(load_all(&db, &after, "ds1").await.unwrap()["password"].as_str(), "eins");
        assert_eq!(load_all(&db, &after, "ds2").await.unwrap()["password"].as_str(), "zwei");
    }

    #[tokio::test]
    async fn rotation_reencrypts_ai_provider_keys_too() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_source(&["ds1"]).await;
        sqlx::query(
            "INSERT INTO ai_providers (id, org_id, name, kind, base_url, model, is_default, created_at, updated_at) \
             VALUES ('p1', NULL, 'P', 'openai', 'http://localhost:11434/v1', 'm', 1, 0, 0)",
        )
        .execute(&db)
        .await
        .unwrap();
        let old = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let mut conn = db.acquire().await.unwrap();
        crate::ai::store::set_key(&mut conn, &old, "p1", Some("sk-alt")).await.unwrap();
        drop(conn);
        // A provider key cannot be read as a data source secret of the same id, nor the reverse.
        let copied = "INSERT INTO datasource_secrets (datasource_id, field, key_id, nonce, ciphertext) \
                      SELECT 'ds1', field, key_id, nonce, ciphertext FROM ai_provider_secrets";
        sqlx::query(copied).execute(&db).await.unwrap();
        assert!(load_all(&db, &old, "ds1").await.is_err());
        sqlx::query("DELETE FROM datasource_secrets").execute(&db).await.unwrap();

        let rotation =
            rotate_with(&db, Keyring::load_from(None, None, None, dir.path(), true).unwrap(), dir.path(), None)
                .await
                .unwrap();
        assert_eq!(rotation.reencrypted, 1);
        let new = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let key = crate::ai::store::load_key(&db, &new, "p1").await.unwrap().unwrap();
        assert_eq!(key.as_str(), "sk-alt");
        assert!(crate::ai::store::load_key(&db, &old, "p1").await.is_err());
    }

    #[tokio::test]
    async fn rotation_reencrypts_webhook_secrets_too() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_source(&[]).await;
        sqlx::query(
            "INSERT INTO alert_contact_points (id, org_id, name, kind, settings, version, created_at, updated_at) \
             VALUES ('cp1', 'o', 'Hook', 'webhook', '{}', 1, 0, 0)",
        )
        .execute(&db)
        .await
        .unwrap();
        let old = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let mut conn = db.acquire().await.unwrap();
        crate::alerting::contact_points::store_secret(&mut conn, &old, "cp1", "current", "abc123").await.unwrap();
        drop(conn);
        let rotation =
            rotate_with(&db, Keyring::load_from(None, None, None, dir.path(), true).unwrap(), dir.path(), None)
                .await
                .unwrap();
        assert_eq!(rotation.reencrypted, 1);
        let new = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let secrets = crate::alerting::contact_points::signing_secrets(&db, &new, "cp1", 0).await.unwrap();
        assert_eq!(secrets.iter().map(|s| s.as_str()).collect::<Vec<_>>(), ["abc123"]);
        assert!(crate::alerting::contact_points::signing_secrets(&db, &old, "cp1", 0).await.is_err());
    }

    #[tokio::test]
    async fn rotation_with_an_external_key_needs_the_new_one() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_source(&["ds1"]).await;
        let old_text = BASE64.encode([4u8; 32]);
        let ring = Keyring::load_from(Some(&old_text), None, None, dir.path(), true).unwrap();
        let mut conn = db.acquire().await.unwrap();
        apply_patch(&mut conn, &ring, "ds1", &[("password".into(), Some(Zeroizing::new("eins".to_string())))].into())
            .await
            .unwrap();
        drop(conn);

        let missing = rotate_with(
            &db,
            Keyring::load_from(Some(&old_text), None, None, dir.path(), true).unwrap(),
            dir.path(),
            None,
        );
        assert!(missing.await.unwrap_err().to_string().contains(NEW_KEY_ENV));
        let new_text = BASE64.encode([5u8; 32]);
        let ring = Keyring::load_from(Some(&old_text), None, None, dir.path(), true).unwrap();
        let rotation = rotate_with(&db, ring, dir.path(), Some(&new_text)).await.unwrap();
        assert_eq!(rotation.reencrypted, 1);
        assert!(rotation.to_string().contains(NEW_KEY_ENV));
        let new = Keyring::load_from(Some(&new_text), None, None, dir.path(), true).unwrap();
        assert_eq!(load_all(&db, &new, "ds1").await.unwrap()["password"].as_str(), "eins");
        assert!(!dir.path().join(KEY_FILE).exists(), "no key file for an external key");
    }

    /// The link of an open invitation whose key is lost goes; everything else that cannot be read
    /// still stops the rotation.
    #[tokio::test]
    async fn rotation_leaves_out_only_the_links_of_open_invitations() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_source(&["ds1"]).await;
        let current = Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let lost = Keyring::from_key(key());
        for (id, ring) in [("readable", &current), ("lost", &lost)] {
            let link = crate::mail::links::seal(ring, id, "token");
            sqlx::query(
                "INSERT INTO invitations (id, org_id, email, role, token_hash, token_key_id, token_nonce, \
                 token_ciphertext, created_at, expires_at, delivery) \
                 VALUES ($1, 'o', 'vera@example.de', 'viewer', $1, $2, $3, $4, 0, $5, 'none')",
            )
            .bind(id)
            .bind(&link.key_id)
            .bind(&link.nonce)
            .bind(&link.ciphertext)
            .bind(i64::MAX)
            .execute(&db)
            .await
            .unwrap();
        }
        let links = async || -> Vec<(String, Option<String>)> {
            sqlx::query_as("SELECT id, token_key_id FROM invitations ORDER BY id").fetch_all(&db).await.unwrap()
        };
        let rotate =
            async || rotate_with(&db, Keyring::load_from(None, None, None, dir.path(), true)?, dir.path(), None).await;

        let mut conn = db.acquire().await.unwrap();
        let secret = [("password".into(), Some(Zeroizing::new("eins".to_string())))].into();
        apply_patch(&mut conn, &lost, "ds1", &secret).await.unwrap();
        drop(conn);
        let before = links().await;
        let err = format!("{:#}", rotate().await.unwrap_err());
        assert!(err.contains("data source ds1; nothing was changed"), "{err}");
        assert_eq!(links().await, before);

        sqlx::query("DELETE FROM datasource_secrets").execute(&db).await.unwrap();

        // A lost key usually hits an ACME file as well: that is seen before a link goes.
        let account = crate::acme::store::StoredAccount {
            directory_url: "https://acme.example.test/directory".into(),
            contact: String::new(),
            credentials: serde_json::json!({}),
        };
        crate::acme::store::save_account(dir.path(), &lost, &account).unwrap();
        let err = format!("{:#}", rotate().await.unwrap_err());
        assert!(err.contains("cannot be decrypted"), "{err}");
        assert_eq!(links().await, before);
        std::fs::remove_dir_all(dir.path().join("acme")).unwrap();

        let done = rotate().await.unwrap();
        assert_eq!((done.reencrypted, done.links_left_out), (1, 1));
        assert!(done.to_string().contains("whose secrets key is not loaded: 1 ("), "{done}");
        assert_eq!(links().await, [("lost".into(), None), ("readable".into(), Some(done.key_id))]);

        // A link whose key is there but which does not decrypt is damage, not a lost key.
        sqlx::query("UPDATE invitations SET token_nonce = 'AAAA' WHERE id = 'readable'").execute(&db).await.unwrap();
        let err = format!("{:#}", rotate().await.unwrap_err());
        assert!(err.contains("the link of invitation readable; nothing was changed"), "{err}");

        sqlx::query("DELETE FROM invitations").execute(&db).await.unwrap();
        let none = rotate().await.unwrap().to_string();
        assert!(none.contains("whose secrets key is not loaded: 0;"), "{none}");
    }

    #[tokio::test]
    async fn rotation_changes_nothing_when_a_blob_is_unreadable() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_source(&["ds1", "ds2"]).await;
        let current_text = BASE64.encode([6u8; 32]);
        let current = Keyring::load_from(Some(&current_text), None, None, dir.path(), true).unwrap();
        let stranger = Keyring::from_key(key());
        let mut conn = db.acquire().await.unwrap();
        apply_patch(
            &mut conn,
            &current,
            "ds1",
            &[("password".into(), Some(Zeroizing::new("eins".to_string())))].into(),
        )
        .await
        .unwrap();
        apply_patch(
            &mut conn,
            &stranger,
            "ds2",
            &[("password".into(), Some(Zeroizing::new("zwei".to_string())))].into(),
        )
        .await
        .unwrap();
        drop(conn);
        let err = rotate_with(&db, current, dir.path(), Some(&BASE64.encode([8u8; 32]))).await.unwrap_err();
        assert!(format!("{err:#}").contains("nothing was changed"), "{err:#}");
        let current = Keyring::load_from(Some(&current_text), None, None, dir.path(), true).unwrap();
        assert_eq!(load_all(&db, &current, "ds1").await.unwrap()["password"].as_str(), "eins");
    }

    fn patch(value: &str) -> SecretPatch {
        [("password".to_string(), Some(Zeroizing::new(value.to_string())))].into()
    }

    #[tokio::test]
    async fn a_lost_key_file_is_an_error_when_secrets_are_stored() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_source(&["ds1"]).await;
        let first = Keyring::load_for_server(dir.path(), &db).await.unwrap();
        let mut conn = db.acquire().await.unwrap();
        apply_patch(&mut conn, &first, "ds1", &patch("eins")).await.unwrap();
        drop(conn);
        drop(first);
        for name in [KEY_FILE, "secrets.key.dpapi"] {
            let _ = std::fs::remove_file(dir.path().join(name));
        }
        let err = Keyring::load_for_server(dir.path(), &db).await.unwrap_err();
        assert!(format!("{err:#}").contains("no secrets key"), "{err:#}");
        assert!(!has_key_file(dir.path()), "no new key was made");
    }

    fn has_key_file(dir: &Path) -> bool {
        [KEY_FILE, "secrets.key.dpapi"].iter().any(|name| dir.join(name).exists())
    }

    /// An empty database without checks, so `insert_blob` can fill any table.
    async fn unchecked_db() -> sqlx::AnyPool {
        let db = crate::db::connect("sqlite::memory:", 1).await.unwrap();
        sqlx::query("PRAGMA foreign_keys = OFF").execute(&db).await.unwrap();
        sqlx::query("PRAGMA ignore_check_constraints = ON").execute(&db).await.unwrap();
        db
    }

    /// One row of `e.table` whose value `key_id` encrypted; every other column gets a filler.
    async fn insert_blob(db: &sqlx::AnyPool, e: &crate::db_copy::Encrypted, key_id: &str, expires_at: i64) {
        let columns: Vec<(String, String)> =
            sqlx::query_as("SELECT name, type FROM pragma_table_info($1)").bind(e.table).fetch_all(db).await.unwrap();
        let (names, values): (Vec<&str>, Vec<String>) = columns
            .iter()
            .map(|(name, kind)| {
                let value = match (name.as_str(), kind.as_str()) {
                    (n, _) if n == e.key_id => format!("'{key_id}'"),
                    ("expires_at", _) => expires_at.to_string(),
                    (_, "BIGINT" | "INTEGER") => "0".to_string(),
                    _ => "'x'".to_string(),
                };
                (name.as_str(), value)
            })
            .unzip();
        let insert = format!("INSERT INTO {} ({}) VALUES ({})", e.table, names.join(", "), values.join(", "));
        sqlx::query(sqlx::AssertSqlSafe(insert)).execute(db).await.unwrap_or_else(|err| panic!("{}: {err}", e.table));
    }

    #[tokio::test]
    async fn a_missing_key_is_never_replaced_while_any_secret_is_stored() {
        for e in crate::db_copy::ENCRYPTED.iter().filter(|e| e.spare.is_none()) {
            let dir = tempfile::tempdir().unwrap();
            let db = unchecked_db().await;
            insert_blob(&db, e, "0123456789abcdef", i64::MAX).await;
            let err = match Keyring::load_for_server(dir.path(), &db).await {
                Ok(_) => panic!("{}: a new key replaced the missing one", e.table),
                Err(err) => format!("{err:#}"),
            };
            for part in [e.what, "no secrets key at", "Put the key file back", KEY_ENV] {
                assert!(err.contains(part), "{}: {part} is not in: {err}", e.table);
            }
            assert!(!has_key_file(dir.path()), "{}: a new key was made", e.table);

            // Nothing is lost with the key once the value has gone.
            sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {}", e.table))).execute(&db).await.unwrap();
            Keyring::load_for_server(dir.path(), &db).await.unwrap();
            assert!(has_key_file(dir.path()), "{}: a first start makes a key", e.table);
            db.close().await;
        }
    }

    /// An open invitation is accepted by the hash of its token, and a sign-in test is started
    /// again: neither keeps a server without its key from starting.
    #[tokio::test]
    async fn values_nobody_has_to_enter_again_do_not_stop_a_start() {
        let spare: Vec<_> = crate::db_copy::ENCRYPTED.iter().filter(|e| e.spare.is_some()).collect();
        assert_eq!(spare.iter().map(|e| e.table).collect::<Vec<_>>(), ["invitations", "sso_sign_ins"]);
        for e in spare {
            let dir = tempfile::tempdir().unwrap();
            let db = unchecked_db().await;
            insert_blob(&db, e, "0123456789abcdef", 1).await;
            assert!(stored_keys(&db, dir.path()).await.unwrap().spare.is_empty(), "{}: expired", e.table);
            sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {}", e.table))).execute(&db).await.unwrap();
            insert_blob(&db, e, "0123456789abcdef", i64::MAX).await;
            // The administrator is told what the lost key means for them.
            let stored = stored_keys(&db, dir.path()).await.unwrap();
            assert_eq!(stored.spare.keys().copied().collect::<Vec<_>>(), [e.spare.unwrap()]);
            Keyring::load_for_server(dir.path(), &db).await.unwrap_or_else(|err| panic!("{}: {err:#}", e.table));
            assert!(has_key_file(dir.path()), "{}", e.table);
            db.close().await;
        }
    }

    /// Whether a file or folder that cannot be read needs a key is not known: with a key the
    /// server starts and names the path, without one it makes none.
    #[tokio::test]
    async fn acme_files_that_cannot_be_read_stop_only_a_new_key() {
        let account = crate::acme::store::StoredAccount {
            directory_url: "https://acme.example.test/directory".into(),
            contact: String::new(),
            credentials: serde_json::json!({}),
        };
        let db = unchecked_db().await;
        for whole_folder in [true, false] {
            let dir = tempfile::tempdir().unwrap();
            // A first start, whose key is taken away below.
            let first = Keyring::load_for_server(dir.path(), &db).await.unwrap();
            let id = first.current_id().to_string();
            let folder = dir.path().join("acme");
            let (path, held) = if whole_folder {
                std::fs::write(&folder, "not a folder").unwrap();
                (folder, None)
            } else {
                crate::acme::store::save_account(dir.path(), &first, &account).unwrap();
                let file = std::fs::read_dir(&folder).unwrap().next().unwrap().unwrap().path();
                let held = make_unreadable(&file);
                (file, Some(held))
            };
            drop(first);
            let stored = stored_keys(&db, dir.path()).await.unwrap();
            let named = stored.unreadable.iter().map(|e| format!("{e:#}")).collect::<Vec<_>>();
            assert!(named.len() == 1 && named[0].contains(&path.display().to_string()), "{named:?}");
            assert_eq!(Keyring::load_for_server(dir.path(), &db).await.unwrap().current_id(), id);

            let name = [KEY_FILE, "secrets.key.dpapi"].into_iter().find(|n| dir.path().join(n).exists()).unwrap();
            std::fs::remove_file(dir.path().join(name)).unwrap();
            let err = format!("{:#}", Keyring::load_for_server(dir.path(), &db).await.unwrap_err());
            assert!(err.contains("no secrets key at") && err.contains(&path.display().to_string()), "{err}");
            assert!(!has_key_file(dir.path()), "a new key was made");
            drop(held);
        }
        db.close().await;
    }

    /// Nobody can read the file while the answer lives. (On Unix `root` could: the test says so.)
    fn make_unreadable(file: &Path) -> std::fs::File {
        let mut options = std::fs::OpenOptions::new();
        options.read(true);
        #[cfg(windows)]
        std::os::windows::fs::OpenOptionsExt::share_mode(&mut options, 0);
        let held = options.open(file).unwrap();
        #[cfg(unix)]
        std::fs::set_permissions(file, std::os::unix::fs::PermissionsExt::from_mode(0o000)).unwrap();
        assert!(std::fs::read(file).is_err(), "run the tests as an ordinary user: root reads every file");
        held
    }

    #[tokio::test]
    async fn a_missing_key_is_never_replaced_while_acme_files_need_it() {
        let ring = Keyring::from_key(SecretKey::from_bytes(&[7; 32]).unwrap());
        let account = crate::acme::store::StoredAccount {
            directory_url: "https://acme.example.test/directory".into(),
            contact: String::new(),
            credentials: serde_json::json!({}),
        };
        let files = tempfile::tempdir().unwrap();
        crate::acme::store::save_account(files.path(), &ring, &account).unwrap();
        let db = unchecked_db().await;
        let err = Keyring::load_for_server(files.path(), &db).await.unwrap_err();
        assert!(format!("{err:#}").contains("ACME account"), "{err:#}");

        // Another server's files, shared through the database.
        let mut conn = db.acquire().await.unwrap();
        crate::acme::store::share(&mut conn, files.path(), 0).await.unwrap();
        drop(conn);
        let other = tempfile::tempdir().unwrap();
        let err = Keyring::load_for_server(other.path(), &db).await.unwrap_err();
        assert!(format!("{err:#}").contains("ACME account"), "{err:#}");
        assert!(!has_key_file(files.path()) && !has_key_file(other.path()));
        db.close().await;
    }

    #[tokio::test]
    async fn a_key_put_back_opens_the_secrets_again() {
        let dir = tempfile::tempdir().unwrap();
        let db = unchecked_db().await;
        let first = Keyring::load_for_server(dir.path(), &db).await.unwrap().current_id().to_string();
        let totp = crate::db_copy::ENCRYPTED.iter().find(|e| e.table == "user_totp").unwrap();
        insert_blob(&db, totp, &first, 0).await;
        let name = [KEY_FILE, "secrets.key.dpapi"].into_iter().find(|n| dir.path().join(n).exists()).unwrap();
        let (key, kept) = (dir.path().join(name), dir.path().join("kept"));
        std::fs::rename(&key, &kept).unwrap();
        Keyring::load_for_server(dir.path(), &db).await.unwrap_err();
        std::fs::rename(&kept, &key).unwrap();
        assert_eq!(Keyring::load_for_server(dir.path(), &db).await.unwrap().current_id(), first);
        db.close().await;
    }

    /// Every place that encrypts with the secrets key, with the table of `db_copy::ENCRYPTED` its
    /// values go to, or why a missing key does not need to look there.
    const PLACES: &[(&str, &[&str])] = &[
        ("acme/store.rs", &["elsewhere: stored_key_ids", "elsewhere: stored_key_ids", "elsewhere: stored_key_ids"]),
        ("ai/store.rs", &["ai_provider_secrets"]),
        ("alerting/contact_points.rs", &["alert_contact_point_secrets"]),
        ("auth/second_factor.rs", &["elsewhere: an app setup of a few minutes, started again", "user_totp"]),
        (
            "backups/archive.rs",
            &["elsewhere: a backup names its key, and a restore asks for it", "elsewhere: with the backup's own key"],
        ),
        ("backups/mod.rs", &["server_secrets", "elsewhere: the archive (backups/archive.rs)"]),
        ("mail/links.rs", &["invitations"]),
        ("mail/settings.rs", &["server_secrets"]),
        ("map/mod.rs", &["server_secrets"]),
        ("outbound.rs", &["server_secrets"]),
        ("routes/sso.rs", &["sso_sign_ins"]),
        (
            "secrets.rs",
            &["elsewhere: fn encrypt", "elsewhere: fn encrypt_with", "datasource_secrets", "elsewhere: rotation"],
        ),
        ("sso/store.rs", &["sso_provider_secrets"]),
    ];

    /// A new kind of secret must be on the list, or a missing key would be replaced while it is
    /// stored. In this file each function counts once: a new wrapper here is found too.
    #[test]
    fn every_place_that_encrypts_is_known() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        // Calls in any spelling (`ring.encrypt(`, `Keyring::encrypt(`), not the definitions.
        let call = regex::Regex::new(r"(fn\s+)?\b(encrypt|encrypt_with)\(").unwrap();
        let function = regex::Regex::new(r"\bfn\s+(\w+)").unwrap();
        let mut found = BTreeMap::new();
        let mut ciphers = BTreeSet::new();
        let mut folders = vec![root.clone()];
        while let Some(folder) = folders.pop() {
            for entry in std::fs::read_dir(&folder).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    folders.push(path);
                } else if path.extension().is_some_and(|e| e == "rs") {
                    let text = std::fs::read_to_string(&path).unwrap().replace("\r\n", "\n");
                    let code = text.split("#[cfg(test)]\nmod ").next().unwrap();
                    let name = path.strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/");
                    if code.contains("Aes256Gcm") {
                        ciphers.insert(name.clone());
                    }
                    let calls = call.captures_iter(code).filter(|c| c.get(1).is_none());
                    let calls = if name == "secrets.rs" {
                        // Rotation encrypts everything there is again.
                        let inside = |at: usize| function.captures_iter(&code[..at]).last().unwrap()[1].to_string();
                        let functions = calls.map(|c| inside(c.get(0).unwrap().start()));
                        let functions: BTreeSet<_> = functions
                            .map(|f| if f.starts_with("reencrypt_") { "rotation".to_string() } else { f })
                            .collect();
                        functions.len()
                    } else {
                        calls.count()
                    };
                    if calls > 0 {
                        found.insert(name, calls);
                    }
                }
            }
        }
        let known: BTreeMap<String, usize> = PLACES.iter().map(|(file, to)| (file.to_string(), to.len())).collect();
        assert_eq!(found, known, "say in PLACES where the values go, and add a new table to db_copy::ENCRYPTED");
        assert_eq!(ciphers.into_iter().collect::<Vec<_>>(), ["backups/archive.rs", "secrets.rs"], "use the keyring");
        for table in PLACES.iter().flat_map(|(_, to)| *to).filter(|to| !to.starts_with("elsewhere: ")) {
            assert!(
                crate::db_copy::ENCRYPTED.iter().any(|e| e.table == *table),
                "{table} is not in db_copy::ENCRYPTED"
            );
        }
    }

    #[tokio::test]
    async fn rotation_refuses_while_a_server_holds_the_key() {
        let dir = tempfile::tempdir().unwrap();
        let mut config = Config::default();
        config.paths.data_dir = dir.path().to_path_buf();
        let db = crate::db::connect(&config.database_url(), 1).await.unwrap();
        let server = Keyring::load_for_server(dir.path(), &db).await.unwrap();
        let err = rotate(&config).await.unwrap_err();
        assert!(format!("{err:#}").contains("stop it first"), "{err:#}");
        drop(server);
        // A server that has not opened its keys yet holds the database.
        let database = crate::db::InstanceLock::acquire(&config.database_url(), dir.path()).unwrap();
        let err = rotate(&config).await.unwrap_err();
        assert!(format!("{err:#}").contains("another Kalzit server is already running"), "{err:#}");
        drop(database);
        // Nor does it run while there is an update in progress, also one it cannot read.
        let plan = crate::updates::install::Layout::new(dir.path()).plan_file();
        std::fs::create_dir_all(plan.parent().unwrap()).unwrap();
        std::fs::write(&plan, "{").unwrap();
        let err = rotate(&config).await.unwrap_err();
        assert!(format!("{err:#}").contains("plan.json"), "{err:#}");
        std::fs::remove_file(&plan).unwrap();
        let done = rotate(&config).await.unwrap();
        assert_eq!(done.reencrypted, 0);
        // A rotation in progress keeps a server from starting.
        let lock = open_lock(dir.path()).unwrap();
        lock.lock().unwrap();
        let err = Keyring::load_for_server(dir.path(), &db).await.unwrap_err();
        assert!(format!("{err:#}").contains("rotate"), "{err:#}");
        // Closed before the folder goes: Windows cannot delete files that are still open.
        drop(lock);
        db.close().await;
        dir.close().unwrap();
    }

    #[tokio::test]
    async fn an_old_external_key_is_read_and_rotated_away() {
        let dir = tempfile::tempdir().unwrap();
        let db = db_with_source(&["ds1"]).await;
        let old_text = BASE64.encode([9u8; 32]);
        let new_text = BASE64.encode([10u8; 32]);
        let old = Keyring::load_from(Some(&old_text), None, None, dir.path(), true).unwrap();
        let mut conn = db.acquire().await.unwrap();
        apply_patch(&mut conn, &old, "ds1", &patch("eins")).await.unwrap();
        drop(conn);
        // The server reads blobs of the old key while the new one is current.
        let both = Keyring::load_from(Some(&new_text), Some(&old_text), None, dir.path(), true).unwrap();
        assert_eq!(load_all(&db, &both, "ds1").await.unwrap()["password"].as_str(), "eins");
        let rotation = rotate_with(&db, both, dir.path(), None).await.unwrap();
        assert_eq!(rotation.reencrypted, 1);
        assert!(rotation.to_string().contains(OLD_KEY_ENV));
        let only_new = Keyring::load_from(Some(&new_text), None, None, dir.path(), true).unwrap();
        assert_eq!(load_all(&db, &only_new, "ds1").await.unwrap()["password"].as_str(), "eins");
        assert!(
            Keyring::load_from(None, Some(&old_text), None, dir.path(), true).is_err(),
            "only next to an external key"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_key_file_readable_by_others_is_refused() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let path = dir.path().join(KEY_FILE);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        let err = Keyring::load_from(None, None, None, dir.path(), true).unwrap_err();
        assert!(format!("{err:#}").contains("chmod 600"), "{err:#}");
    }

    #[cfg(windows)]
    #[test]
    fn key_files_get_a_private_acl() {
        let dir = tempfile::tempdir().unwrap();
        Keyring::load_from(None, None, None, dir.path(), true).unwrap();
        let path = dir.path().join(DPAPI_KEY_FILE);
        let sddl = acl::dacl_sddl(&path).unwrap();
        let dacl = sddl.split("D:").nth(1).unwrap_or_default().trim().to_string();
        assert!(dacl.starts_with('P'), "not inherited: {sddl}");
        let trustees: Vec<&str> =
            dacl.split(')').filter_map(|ace| ace.rsplit(';').next()).filter(|t| !t.is_empty()).collect();
        assert!(trustees.contains(&"SY") && trustees.contains(&"BA"), "{sddl}");
        for broad in ["WD", "AU", "BU"] {
            assert!(!trustees.contains(&broad), "{broad} may not read the key: {sddl}");
        }
    }

    /// `kalzit secrets rotate` from an elevated prompt: the service still opens the key.
    #[cfg(windows)]
    #[tokio::test]
    async fn a_key_rotated_by_an_administrator_stays_open_to_the_service() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        let Some(sid) = acl::service_folder(&data) else { return };
        let db = db_with_source(&["ds1"]).await;
        let keyring = Keyring::load_from(None, None, None, &data, true).unwrap();
        acl::assert_private_for(&data.join(DPAPI_KEY_FILE), &sid);
        let before = keyring.current_id().to_string();
        let said = rotate_with(&db, keyring, &data, None).await.unwrap().to_string();
        assert!(said.contains(&sid) && !said.contains("warning"), "{said}");
        assert_ne!(Keyring::load_from(None, None, None, &data, false).unwrap().current_id(), before);
        acl::assert_private_for(&data.join(DPAPI_KEY_FILE), &sid);
        db.close().await;
    }
}
