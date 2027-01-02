//! `kalzit db copy`: copies all of Kalzit's own data from its SQLite database into an empty
//! PostgreSQL database, one way, to move an installation to PostgreSQL (several servers,
//! docs/operations/high-availability.md). There is no way back to SQLite and no MySQL/MariaDB.
//!
//! The server must be stopped: the copy holds the SQLite database's instance lock (`db::InstanceLock`),
//! so it refuses to run next to a server, and no server starts on the database while it runs. Both
//! databases must be at this build's schema: the source because this build knows only its own
//! tables, the target because the copy creates it. The target's schema and every row are written in
//! one transaction, so a failed copy leaves the target as empty as it was.
//!
//! Values keep their ids, bytes and numbers. Secrets stay encrypted as they are; the copy first
//! checks that the secrets key of this machine reads them, since the server on PostgreSQL needs
//! the same key. Afterwards the row count of every table is compared with the source.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::path::Path;

use anyhow::{Context, Result, bail};
use futures_util::TryStreamExt;
use sqlx::postgres::{PgConnection, Postgres};
use sqlx::sqlite::{SqliteConnectOptions, SqliteConnection, SqliteRow};
use sqlx::{AssertSqlSafe, Connection, QueryBuilder, Row, TypeInfo, ValueRef};

use crate::config::Config;
use crate::db::redact;
use crate::secrets::{Blob, Keyring};

/// Every table of Kalzit's database, each after the tables it refers to. A migration that adds a
/// table (`migrations`, `migrations/additions`) adds it here too; a test holds this list to them.
#[rustfmt::skip]
pub const TABLES: &[&str] = &[
    "acme_challenges", "acme_shared", "audit_events", "branding_logo", "cluster_events", "cluster_instances",
    "cluster_jobs", "cluster_leader", "cluster_versions", "orgs", "passkey_sign_ins", "plugin_catalog", "plugin_handovers",
    "plugin_host", "plugin_keys", "plugin_packages", "plugin_tombstones", "plugins", "saml_assertions",
    "server_secrets", "server_settings", "setup_lock", "sort_key_state", "sso_providers", "sso_sign_ins",
    "users", "ai_chats", "ai_providers", "ai_usage", "datasources", "email_changes", "email_confirmations",
    "ldap_deactivations", "ldap_sync_runs", "org_members", "org_quotas", "org_settings", "password_resets", "playlists",
    "plugin_org_blocks", "resource_grants", "server_admin_visits", "restricted_tombstones", "roles", "scim_groups", "scim_managed",
    "scim_orgs", "scim_users", "second_factor_lockouts", "service_accounts", "sessions",
    "sign_in_challenges", "sso_identities", "sso_managed", "sso_pending_mappings", "sso_provider_secrets",
    "membership_groups", "membership_holds",
    "membership_hand_roles", "org_team_group_providers",
    "team_contexts", "teams", "usage_dashboard_views", "usage_panel_runs", "usage_source_queries",
    "user_passkeys", "user_preferences", "user_recovery_codes", "user_totp", "ai_chat_messages",
    "ai_chat_feedback", "ai_datasource_access", "ai_notice_acks", "ai_provider_secrets", "api_tokens",
    "datasource_health", "tigergraph_installed_queries",
    "datasource_secrets", "explore_history", "folders", "invitations", "role_permissions",
    "scim_group_members", "sso_group_mappings", "sso_identity_groups", "team_members", "team_roles",
    "analyses", "dashboards", "library_panels", "analysis_sources", "analysis_uses", "analysis_versions", "analysis_opens",
    "analysis_stars", "start_views", "profile_pictures", "profile_details", "presence", "dashboard_selection",
    "exploration_notes", "exploration_snapshots", "exploration_links",
    "annotations", "comments", "comment_mentions", "dashboard_pins", "dashboard_stars", "dashboard_tags", "dashboard_versions",
    "dashboard_views", "library_panel_uses", "panel_view_state",
    "alert_contact_points", "alert_contact_point_secrets", "alert_history", "alert_silences", "alert_rules",
    "alert_instances", "alert_rule_contact_points", "alert_deliveries", "alert_delivery_keys",
    "alert_owed_resolves", "alert_policies", "alert_policy_contact_points", "alert_policy_escalations",
    "alert_groups", "alert_group_pending", "alert_jira_issues",
    "registrations", "backup_runs", "app_org_settings", "app_storage",
    "provisioned_resources", "dashboard_import_reports", "public_links", "snapshots", "share_tombstones",
    "reports", "report_csv_options", "report_runs", "report_unsubscribes",
    "network_profiles", "network_profile_orgs", "network_routes",
    "sign_in_pictures", "sign_in_pages",
];

/// Tables whose rows refer to rows of the same table (by `id`), with the referring column: their
/// rows are copied parents first.
pub const SELF_REFERENCES: &[(&str, &str)] =
    &[("folders", "parent_id"), ("alert_policies", "parent_id"), ("comments", "thread_id")];

/// The most bind parameters one INSERT carries (PostgreSQL allows 65535).
const MAX_BINDS: usize = 30_000;

/// The columns that hold encrypted values: the copy decrypts every one of them before it writes
/// anything, and a server creates a secrets key only while none of them holds a value
/// that is not `spare` (`Keyring::load_for_server`). A test finds every `*key_id` column of the schema here, another
/// one (`secrets`) every place that encrypts.
pub struct Encrypted {
    pub table: &'static str,
    /// What the values belong to, for messages to the administrator.
    pub what: &'static str,
    /// For values nobody has to enter again: what is lost without their key. They expire with the
    /// row (`expires_at`) and never keep a server from making a new key.
    pub spare: Option<&'static str>,
    /// The row's id, from which `owner` makes the associated data's owner.
    id: &'static str,
    /// The field of the associated data: a column, or the same text for every row.
    field: Field,
    pub key_id: &'static str,
    nonce: &'static str,
    ciphertext: &'static str,
    owner: fn(&str) -> String,
}

/// What a lost key means for open invitations.
pub const INVITATION_LINKS: &str =
    "open invitations can still be accepted, but their links cannot be shown again: send them again instead";

enum Field {
    Column(&'static str),
    Fixed(&'static str),
}

fn as_is(id: &str) -> String {
    id.to_string()
}

pub const ENCRYPTED: &[Encrypted] = &[
    Encrypted {
        table: "datasource_secrets",
        what: "data sources",
        spare: None,
        id: "datasource_id",
        field: Field::Column("field"),
        key_id: "key_id",
        nonce: "nonce",
        ciphertext: "ciphertext",
        owner: as_is,
    },
    Encrypted {
        table: "ai_provider_secrets",
        what: "AI providers",
        spare: None,
        id: "provider_id",
        field: Field::Column("field"),
        key_id: "key_id",
        nonce: "nonce",
        ciphertext: "ciphertext",
        owner: crate::ai::store::secret_owner,
    },
    Encrypted {
        table: "sso_provider_secrets",
        what: "sign-in providers",
        spare: None,
        id: "provider_id",
        field: Field::Column("field"),
        key_id: "key_id",
        nonce: "nonce",
        ciphertext: "ciphertext",
        owner: crate::sso::store::secret_owner,
    },
    Encrypted {
        table: "alert_contact_point_secrets",
        what: "contact points",
        spare: None,
        id: "contact_point_id",
        field: Field::Column("field"),
        key_id: "key_id",
        nonce: "nonce",
        ciphertext: "ciphertext",
        owner: crate::alerting::contact_points::secret_owner,
    },
    Encrypted {
        table: "server_secrets",
        what: "server settings (mail, proxies, backups, map)",
        spare: None,
        id: "owner",
        field: Field::Column("field"),
        key_id: "key_id",
        nonce: "nonce",
        ciphertext: "ciphertext",
        owner: as_is,
    },
    Encrypted {
        table: "user_totp",
        what: "authenticator apps",
        spare: None,
        id: "user_id",
        field: Field::Fixed("totp"),
        key_id: "key_id",
        nonce: "nonce",
        ciphertext: "ciphertext",
        owner: crate::auth::second_factor::totp_owner,
    },
    Encrypted {
        table: "invitations",
        what: "invitations",
        spare: Some(INVITATION_LINKS),
        id: "id",
        field: Field::Fixed(crate::mail::links::TOKEN_FIELD),
        key_id: "token_key_id",
        nonce: "token_nonce",
        ciphertext: "token_ciphertext",
        owner: crate::mail::links::owner,
    },
    Encrypted {
        table: "sso_sign_ins",
        what: "a sign-in test",
        spare: Some("a sign-in test that was running has to be started again"),
        id: "id",
        field: Field::Fixed(crate::sso::store::CLIENT_SECRET),
        key_id: "draft_secret_key_id",
        nonce: "draft_secret_nonce",
        ciphertext: "draft_secret",
        owner: crate::sso::store::test_owner,
    },
];

/// What `kalzit db copy` did.
#[derive(Debug)]
pub struct Summary {
    /// The target, with its password masked.
    pub target: String,
    pub schema_version: i64,
    /// Rows per table, the same in source and target.
    pub tables: Vec<(&'static str, i64)>,
    /// Stored secrets, every one decrypted with this machine's key (0: none stored).
    pub secrets_checked: usize,
    /// Open invitations copied without their link: its key is not loaded.
    pub links_left_out: u64,
    /// Texts copied without their NUL characters: table, column, how many.
    pub without_nul: Vec<(&'static str, String, u64)>,
}

impl fmt::Display for Summary {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let width = self.tables.iter().map(|(t, _)| t.len()).max().unwrap_or(0);
        for (table, rows) in &self.tables {
            writeln!(f, "  {table:<width$}  {rows:>10}")?;
        }
        let total: i64 = self.tables.iter().map(|(_, n)| n).sum();
        writeln!(
            f,
            "copied {total} rows in {} tables to {} (schema {}); every table has the same number of rows as the source",
            self.tables.len(),
            self.target,
            self.schema_version
        )?;
        for (table, column, texts) in &self.without_nul {
            writeln!(
                f,
                "{table}: NUL characters left out of {texts} texts in {column}, PostgreSQL cannot store them; \
                 everything else is copied as it is"
            )?;
        }
        if self.links_left_out > 0 {
            writeln!(
                f,
                "invitation links left out, whose secrets key is not loaded: {} ({INVITATION_LINKS})",
                self.links_left_out
            )?;
        }
        if self.secrets_checked == 0 {
            write!(f, "no encrypted secrets are stored")
        } else {
            write!(
                f,
                "{} encrypted secrets were copied as they are, and each one decrypts with this machine's secrets key; \
                 the server on PostgreSQL needs the same key",
                self.secrets_checked
            )
        }
    }
}

/// Copies the configured SQLite database into the empty PostgreSQL database at `target_url`.
pub async fn copy(config: &Config, target_url: &str) -> Result<Summary> {
    let source_url = config.database_url();
    let Some(file) = crate::db::sqlite_file(&source_url) else {
        bail!(
            "the configured database ({}) is not a SQLite file; `kalzit db copy` copies from SQLite to PostgreSQL",
            redact(&source_url)
        );
    };
    // A running server holds this lock; holding it keeps a server from starting during the copy.
    let _lock = crate::db::InstanceLock::acquire(&source_url, &config.paths.data_dir)
        .context("stop the Kalzit server before copying its database")?;
    crate::db::settle_restore(&file)?;
    let data_dir = config.paths.data_dir.clone();
    copy_file(&file, target_url, move || Keyring::load(&data_dir)).await
}

/// Copies the SQLite database `source` into the empty PostgreSQL database at `target_url`;
/// `keyring` loads the secrets key when secrets are stored. The caller keeps servers away.
pub async fn copy_file(source: &Path, target_url: &str, keyring: impl FnOnce() -> Result<Keyring>) -> Result<Summary> {
    let target_name = redact(target_url);
    if !(target_url.starts_with("postgres://") || target_url.starts_with("postgresql://")) {
        bail!("the target must be a PostgreSQL URL (postgres://user@host/database), not {target_name}");
    }
    if !source.is_file() {
        bail!("the SQLite database {} does not exist", source.display());
    }
    let options = SqliteConnectOptions::new()
        .filename(source)
        .create_if_missing(false)
        .busy_timeout(crate::db::SQLITE_BUSY_TIMEOUT);
    let mut source_conn = SqliteConnection::connect_with(&options)
        .await
        .with_context(|| format!("opening the SQLite database {}", source.display()))?;
    let result = copy_from(&mut source_conn, target_url, &target_name, keyring).await;
    // Closed on every path, a failed copy included: a connection that is only dropped closes its
    // file later on its worker thread, and until then Windows refuses to move or delete it.
    source_conn.close().await.ok();
    result
}

/// `copy_file` once the source is open.
async fn copy_from(
    source_conn: &mut SqliteConnection,
    target_url: &str,
    target_name: &str,
    keyring: impl FnOnce() -> Result<Keyring>,
) -> Result<Summary> {
    sqlx::query("PRAGMA query_only = ON").execute(&mut *source_conn).await?;
    // One read snapshot for checks, rows and counts.
    let mut src = begin_read(source_conn).await?;

    let latest = crate::db::latest_migration();
    let (version,): (i64,) = sqlx::query_as("SELECT COALESCE(MAX(version), 0) FROM _sqlx_migrations WHERE success")
        .fetch_one(&mut *src)
        .await
        .context("reading the schema version of the SQLite database (is it Kalzit's database?)")?;
    if version != latest {
        bail!(
            "the SQLite database has schema {version}, this Kalzit has schema {latest}; both must be the same. {}",
            if version < latest {
                "Start this Kalzit version once on the SQLite database (it updates the schema), stop it, then copy"
            } else {
                "Copy with the newer Kalzit version that wrote the database"
            }
        );
    }
    let found: BTreeSet<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' \
         AND name NOT IN ('_sqlx_migrations', '_kalzit_additions')",
    )
    .fetch_all(&mut *src)
    .await?
    .into_iter()
    .collect();
    let known: BTreeSet<String> = TABLES.iter().map(|t| t.to_string()).collect();
    let unknown: Vec<&String> = found.difference(&known).collect();
    let missing: Vec<&String> = known.difference(&found).collect();
    if unknown.is_empty() && !missing.is_empty() {
        // A version with the same migrations wrote it, before this one added tables.
        bail!(
            "the SQLite database does not have the tables {missing:?} yet. Start this Kalzit version once on the \
             SQLite database (it adds them), stop it, then copy"
        );
    }
    if !unknown.is_empty() {
        bail!(
            "the SQLite database's tables differ from schema {latest} (unknown: {unknown:?}, missing: {missing:?}). \
             Copy with the Kalzit version that wrote the database"
        );
    }

    let secrets = check_secrets(&mut src, keyring).await?;

    let mut target = PgConnection::connect(target_url).await.with_context(|| format!("connecting to {target_name}"))?;
    let result = copy_into(&mut src, &mut target, target_name, secrets).await;
    target.close().await.ok();
    result
}

/// `copy_file` once the target is connected: refuses a target that is not empty, then writes the
/// schema and every row in one transaction.
async fn copy_into(
    src: &mut SqliteConnection,
    target: &mut PgConnection,
    target_name: &str,
    secrets: Checked,
) -> Result<Summary> {
    let latest = crate::db::latest_migration();
    let schema: Option<String> = sqlx::query_scalar("SELECT current_schema()::text").fetch_one(&mut *target).await?;
    let Some(schema) = schema else {
        bail!("{target_name} has no schema to create the tables in (check the search_path)");
    };
    let (existing,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = current_schema()")
            .fetch_one(&mut *target)
            .await?;
    if existing > 0 {
        bail!(
            "the target database is not empty: schema {schema} on {target_name} has {existing} tables. Copy into a new, \
             empty database"
        );
    }

    let mut tx = begin_write(target).await?;
    crate::db::migrate(&mut *tx).await.context("creating the schema in the target database")?;
    let (target_version,): (i64,) =
        sqlx::query_as("SELECT COALESCE(MAX(version), 0) FROM _sqlx_migrations WHERE success")
            .fetch_one(&mut *tx)
            .await?;
    if target_version != latest {
        bail!("the target database has schema {target_version} after the migrations, expected {latest}");
    }
    // The migrations insert a few rows of their own; the source has them too.
    for table in TABLES.iter().rev() {
        sqlx::query(AssertSqlSafe(format!("DELETE FROM {}", ident(table)))).execute(&mut *tx).await?;
    }
    let mut without_nul = Vec::new();
    for table in TABLES {
        let changed = copy_table(src, &mut tx, table).await.with_context(|| format!("copying table {table}"))?;
        without_nul.extend(changed.into_iter().map(|(column, texts)| (*table, column, texts)));
    }
    reset_sequences(&mut tx).await?;
    let mut links_left_out = 0;
    for key_id in &secrets.lost_links {
        links_left_out += sqlx::query(
            "UPDATE invitations SET token_key_id = NULL, token_nonce = NULL, token_ciphertext = NULL \
             WHERE token_key_id = $1",
        )
        .bind(key_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    }

    let mut tables = Vec::with_capacity(TABLES.len());
    let mut mismatches = Vec::new();
    for table in TABLES {
        let count = format!("SELECT COUNT(*) FROM {}", ident(table));
        let (source_rows,): (i64,) = sqlx::query_as(AssertSqlSafe(count.clone())).fetch_one(&mut *src).await?;
        let (target_rows,): (i64,) = sqlx::query_as(AssertSqlSafe(count)).fetch_one(&mut *tx).await?;
        if source_rows != target_rows {
            mismatches.push(format!("{table}: {source_rows} in SQLite, {target_rows} in PostgreSQL"));
        }
        tables.push((*table, source_rows));
    }
    if !mismatches.is_empty() {
        // Dropping the transaction rolls it back: the target stays empty.
        bail!("the row counts differ, nothing was written to the target: {}", mismatches.join("; "));
    }
    commit(tx).await.context("committing the copy")?;
    Ok(Summary {
        target: target_name.to_string(),
        schema_version: latest,
        tables,
        secrets_checked: secrets.decrypted,
        links_left_out,
        without_nul,
    })
}

/// A read transaction on the source: its first read fixes the snapshot every later read sees.
#[expect(clippy::disallowed_methods, reason = "the copy's own connections, outside the server's pools")]
async fn begin_read(conn: &mut SqliteConnection) -> Result<sqlx::Transaction<'_, sqlx::Sqlite>> {
    Ok(conn.begin().await?)
}

#[expect(clippy::disallowed_methods, reason = "the copy's own connections, outside the server's pools")]
async fn begin_write(conn: &mut PgConnection) -> Result<sqlx::Transaction<'_, Postgres>> {
    Ok(conn.begin().await?)
}

#[expect(clippy::disallowed_methods, reason = "the copy's own connections, outside the server's pools")]
async fn commit(tx: sqlx::Transaction<'_, Postgres>) -> Result<()> {
    Ok(tx.commit().await?)
}

/// What `check_secrets` found.
#[derive(Default)]
struct Checked {
    decrypted: usize,
    /// The keys of invitation links that are not loaded. The links stay out of the copy.
    lost_links: BTreeSet<String>,
}

/// Checks that this machine's secrets key reads the stored secrets, which stay encrypted in the
/// copy: every key id must be loaded and every value of `ENCRYPTED` must decrypt. Nothing of them
/// is printed. Only the link of an open invitation may have another key: it is there to be shown
/// again, and the invitation is accepted without it.
async fn check_secrets(src: &mut SqliteConnection, keyring: impl FnOnce() -> Result<Keyring>) -> Result<Checked> {
    let mut rows = Vec::new();
    for e in ENCRYPTED {
        // A fixed field reads the id twice, to keep one row shape.
        let field = match e.field {
            Field::Column(column) => ident(column),
            Field::Fixed(_) => ident(e.id),
        };
        let select = format!(
            "SELECT {id}, {field}, {key}, {nonce}, {ciphertext} FROM {table} WHERE {key} IS NOT NULL",
            id = ident(e.id),
            key = ident(e.key_id),
            nonce = ident(e.nonce),
            ciphertext = ident(e.ciphertext),
            table = ident(e.table)
        );
        let found: Vec<(String, String, String, String, String)> =
            sqlx::query_as(AssertSqlSafe(select)).fetch_all(&mut *src).await?;
        for (id, field, key_id, nonce, ciphertext) in found {
            let field = match e.field {
                Field::Column(_) => field,
                Field::Fixed(fixed) => fixed.to_string(),
            };
            rows.push((e.table, (e.owner)(&id), field, Blob { key_id, nonce, ciphertext }));
        }
    }
    if rows.is_empty() {
        return Ok(Checked::default());
    }
    let ring = keyring().context("loading the secrets key, which the stored secrets need")?;
    let mut lost_links = BTreeSet::new();
    rows.retain(|(table, _, _, blob)| {
        let lost = *table == "invitations" && !ring.knows(&blob.key_id);
        if lost {
            lost_links.insert(blob.key_id.clone());
        }
        !lost
    });
    let foreign: BTreeSet<&str> =
        rows.iter().map(|(_, _, _, blob)| blob.key_id.as_str()).filter(|id| !ring.knows(id)).collect();
    if !foreign.is_empty() {
        bail!(
            "the stored secrets are encrypted with keys {foreign:?}, but this machine's secrets key is {} (from {}). \
             Run the copy with the key of the server that wrote the database ({} or its data directory); the server on \
             PostgreSQL needs that key too",
            ring.current_id(),
            ring.source(),
            crate::secrets::KEY_ENV
        );
    }
    for (_, owner, field, blob) in &rows {
        ring.decrypt(owner, field, blob)
            .with_context(|| format!("the stored secret {field} of {owner} cannot be read with this machine's key"))?;
    }
    Ok(Checked { decrypted: rows.len(), lost_links })
}

/// The PostgreSQL types of Kalzit's columns, and what the copy writes into them.
#[derive(Clone, Copy, Debug)]
enum Kind {
    Int,
    /// `double precision` (alerting values); SQLite stores REAL, or INTEGER for whole numbers.
    Float,
    Text,
    Bytes,
}

impl Kind {
    fn of(data_type: &str) -> Option<Self> {
        Some(match data_type {
            "bigint" | "integer" | "smallint" => Kind::Int,
            "double precision" => Kind::Float,
            "text" | "character varying" | "character" => Kind::Text,
            "bytea" => Kind::Bytes,
            _ => return None,
        })
    }
}

/// One value, typed for its target column (a NULL too: PostgreSQL wants the column's type).
#[derive(Debug, PartialEq)]
enum Value {
    Int(Option<i64>),
    Float(Option<f64>),
    Text(Option<String>),
    Bytes(Option<Vec<u8>>),
}

/// Column `i` of a SQLite row as a value for a column of `kind`. SQLite keeps a type per value,
/// not per column, so the value's own storage class decides how it is read.
fn read(row: &SqliteRow, i: usize, kind: Kind) -> Result<Value> {
    let raw = row.try_get_raw(i)?;
    if raw.is_null() {
        return Ok(match kind {
            Kind::Int => Value::Int(None),
            Kind::Float => Value::Float(None),
            Kind::Text => Value::Text(None),
            Kind::Bytes => Value::Bytes(None),
        });
    }
    let class = raw.type_info().name().to_string();
    let int = || row.try_get_unchecked::<i64, _>(i);
    let float = || row.try_get_unchecked::<f64, _>(i);
    let text = || row.try_get_unchecked::<String, _>(i);
    let bytes = || row.try_get_unchecked::<Vec<u8>, _>(i);
    // Only what Kalzit writes; anything else fails the copy with the table and column.
    Ok(match (kind, class.as_str()) {
        (Kind::Int, "INTEGER") => Value::Int(Some(int()?)),
        (Kind::Float, "REAL") => Value::Float(Some(float()?)),
        // SQLite keeps a whole number written into a REAL column as INTEGER.
        (Kind::Float, "INTEGER") => Value::Float(Some(int()? as f64)),
        (Kind::Text, "TEXT") => Value::Text(Some(text()?)),
        (Kind::Bytes, "BLOB") => Value::Bytes(Some(bytes()?)),
        // A BYTEA column keeps its default '' as text in SQLite.
        (Kind::Bytes, "TEXT") => Value::Bytes(Some(text()?.into_bytes())),
        (kind, class) => bail!("a {class} value cannot go into a column of kind {kind:?}"),
    })
}

/// The columns of the target's `table` that tell its rows apart or name rows of other tables:
/// those of a primary key, a unique index or a foreign key.
async fn key_columns(tx: &mut PgConnection, table: &str) -> Result<BTreeSet<String>> {
    let columns: Vec<String> = sqlx::query_scalar(
        "SELECT a.attname::text FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid \
         WHERE t.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema()) \
         AND t.relname::text = $1 AND (\
         EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = t.oid AND i.indisunique AND a.attnum = ANY(i.indkey)) \
         OR EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = t.oid AND c.contype = 'f' \
         AND a.attnum = ANY(c.conkey)))",
    )
    .bind(table)
    .fetch_all(&mut *tx)
    .await?;
    Ok(columns.into_iter().collect())
}

/// The columns of the target's primary key of `table`, which name a row in a message.
async fn primary_key(tx: &mut PgConnection, table: &str) -> Result<Vec<String>> {
    Ok(sqlx::query_scalar(
        "SELECT a.attname::text FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid \
         JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey) \
         WHERE t.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema()) \
         AND t.relname::text = $1 AND i.indisprimary ORDER BY a.attnum",
    )
    .bind(table)
    .fetch_all(&mut *tx)
    .await?)
}

/// Copies every row of `table` in batches. PostgreSQL takes no NUL character in a text: they are
/// left out, and the answer says from how many texts of which column. In a column of
/// `key_columns` they fail the copy, since two rows could become one.
async fn copy_table(src: &mut SqliteConnection, tx: &mut PgConnection, table: &str) -> Result<BTreeMap<String, u64>> {
    let columns: Vec<(String, String)> = sqlx::query_as(
        "SELECT column_name::text, data_type::text FROM information_schema.columns \
         WHERE table_schema = current_schema() AND table_name::text = $1 ORDER BY ordinal_position",
    )
    .bind(table)
    .fetch_all(&mut *tx)
    .await?;
    let source_columns: BTreeSet<String> = sqlx::query_scalar("SELECT name FROM pragma_table_info(?)")
        .bind(table)
        .fetch_all(&mut *src)
        .await?
        .into_iter()
        .collect();
    let target_columns: BTreeSet<String> = columns.iter().map(|(c, _)| c.clone()).collect();
    if source_columns != target_columns {
        bail!("the columns differ: SQLite has {source_columns:?}, PostgreSQL has {target_columns:?}");
    }
    let mut kinds = Vec::with_capacity(columns.len());
    for (column, data_type) in &columns {
        kinds
            .push(Kind::of(data_type).with_context(|| {
                format!("column {column} has the type {data_type}, which the copy does not handle")
            })?);
    }
    let list = columns.iter().map(|(c, _)| format!("{}.{}", ident(table), ident(c))).collect::<Vec<_>>().join(", ");
    let select = match SELF_REFERENCES.iter().find(|(t, _)| *t == table) {
        // Parents first; a row whose parent is missing is left out and fails the count check.
        Some((_, parent)) => format!(
            "WITH RECURSIVE tree(id, depth) AS (SELECT id, 0 FROM {t} WHERE {p} IS NULL \
             UNION ALL SELECT x.id, tree.depth + 1 FROM {t} x JOIN tree ON x.{p} = tree.id WHERE tree.depth < 100000) \
             SELECT {list} FROM {t} JOIN tree ON tree.id = {t}.id ORDER BY tree.depth",
            t = ident(table),
            p = ident(parent)
        ),
        None => format!("SELECT {list} FROM {}", ident(table)),
    };
    let insert = format!(
        "INSERT INTO {} ({}) ",
        ident(table),
        columns.iter().map(|(c, _)| ident(c)).collect::<Vec<_>>().join(", ")
    );
    let keys = key_columns(tx, table).await?;
    let primary = primary_key(tx, table).await?;
    let batch_rows = (MAX_BINDS / columns.len().max(1)).clamp(1, 1000);
    let mut rows = sqlx::query(AssertSqlSafe(select)).fetch(&mut *src);
    let mut batch: Vec<Vec<Value>> = Vec::with_capacity(batch_rows);
    let mut without_nul = BTreeMap::new();
    while let Some(row) = rows.try_next().await? {
        let mut values = Vec::with_capacity(kinds.len());
        for (i, kind) in kinds.iter().enumerate() {
            let column = &columns[i].0;
            let mut value = read(&row, i, *kind).with_context(|| format!("column {column}"))?;
            if let Value::Text(Some(text)) = &mut value
                && text.contains('\0')
            {
                if keys.contains(column) {
                    // Written as in Rust: the NUL character shows as \0.
                    let mut key = Vec::new();
                    for (i, (name, _)) in columns.iter().enumerate().filter(|(_, (name, _))| primary.contains(name)) {
                        key.push(match read(&row, i, kinds[i])? {
                            Value::Text(Some(text)) => format!("{name} = {text:?}"),
                            Value::Int(Some(number)) => format!("{name} = {number}"),
                            _ => format!("{name} without a readable value"),
                        });
                    }
                    bail!(
                        "column {column} of the row with {} holds a NUL character, which PostgreSQL cannot store, in a \
                         value that tells rows apart; change that value or remove the row, then copy again",
                        key.join(", ")
                    );
                }
                *text = crate::text::without_nul(text).into_owned();
                *without_nul.entry(column.clone()).or_default() += 1;
            }
            values.push(value);
        }
        batch.push(values);
        if batch.len() == batch_rows {
            insert_batch(tx, &insert, std::mem::take(&mut batch)).await?;
        }
    }
    if !batch.is_empty() {
        insert_batch(tx, &insert, batch).await?;
    }
    Ok(without_nul)
}

async fn insert_batch(tx: &mut PgConnection, insert: &str, batch: Vec<Vec<Value>>) -> Result<()> {
    let mut query = QueryBuilder::<Postgres>::new(insert);
    query.push_values(batch, |mut row, values| {
        for value in values {
            match value {
                Value::Int(v) => row.push_bind(v),
                Value::Float(v) => row.push_bind(v),
                Value::Text(v) => row.push_bind(v),
                Value::Bytes(v) => row.push_bind(v),
            };
        }
    });
    query.build().execute(&mut *tx).await?;
    Ok(())
}

/// Sets every sequence that fills a column of the target after the highest copied value, so new
/// rows do not collide with copied ones. Kalzit's ids are texts today; this keeps a later serial
/// column right.
async fn reset_sequences(tx: &mut PgConnection) -> Result<()> {
    let serials: Vec<(String, String, String)> = sqlx::query_as(
        // From the catalog: a function such as pg_get_serial_sequence would also run on the rows of
        // other schemas before the filter, and fail on their names.
        "SELECT t.relname::text, a.attname::text, quote_ident(n.nspname) || '.' || quote_ident(s.relname) \
         FROM pg_class s \
         JOIN pg_namespace n ON n.oid = s.relnamespace \
         JOIN pg_depend d ON d.objid = s.oid AND d.classid = 'pg_class'::regclass \
              AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i') \
         JOIN pg_class t ON t.oid = d.refobjid \
         JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid \
         WHERE s.relkind = 'S' AND t.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema())",
    )
    .fetch_all(&mut *tx)
    .await?;
    for (table, column, sequence) in serials {
        sqlx::query(AssertSqlSafe(format!(
            "SELECT setval($1::regclass, COALESCE((SELECT MAX({c}) FROM {t}), 0) + 1, false)",
            c = ident(&column),
            t = ident(&table)
        )))
        .bind(&sequence)
        .execute(&mut *tx)
        .await
        .with_context(|| format!("resetting the sequence of {table}.{column}"))?;
    }
    Ok(())
}

/// A quoted SQL identifier (the same quoting in SQLite and PostgreSQL).
fn ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A new migration that adds a table must add it to `TABLES`, after the tables it refers to;
    /// a table that refers to itself needs an entry in `SELF_REFERENCES`.
    #[tokio::test]
    async fn tables_follow_the_migrations() {
        let db = crate::db::connect("sqlite::memory:", 1).await.unwrap();
        let found: BTreeSet<String> = sqlx::query_scalar(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' \
             AND name NOT IN ('_sqlx_migrations', '_kalzit_additions')",
        )
        .fetch_all(&db)
        .await
        .unwrap()
        .into_iter()
        .collect();
        let listed: BTreeSet<String> = TABLES.iter().map(|t| t.to_string()).collect();
        assert_eq!(listed.len(), TABLES.len(), "a table is listed twice");
        let missing: Vec<_> = found.difference(&listed).collect();
        assert!(missing.is_empty(), "tables the copy does not handle; add them to db_copy::TABLES: {missing:?}");
        let gone: Vec<_> = listed.difference(&found).collect();
        assert!(gone.is_empty(), "db_copy::TABLES lists tables the migrations do not create: {gone:?}");
        for (position, table) in TABLES.iter().enumerate() {
            let parents: Vec<(String, String)> =
                sqlx::query_as("SELECT \"table\", \"from\" FROM pragma_foreign_key_list($1)")
                    .bind(*table)
                    .fetch_all(&db)
                    .await
                    .unwrap();
            for (parent, column) in parents {
                if parent == *table {
                    assert!(
                        SELF_REFERENCES.contains(&(*table, column.as_str())),
                        "{table}.{column} refers to {table}: add it to db_copy::SELF_REFERENCES"
                    );
                    continue;
                }
                let at = TABLES.iter().position(|t| *t == parent).unwrap();
                assert!(at < position, "{table} refers to {parent}, which must come before it in db_copy::TABLES");
            }
        }
        db.close().await;
    }

    /// Every column that names a secrets key holds encrypted values, which the copy must decrypt
    /// before it writes anything (`plugin_keys` holds public signing keys, not secrets).
    #[tokio::test]
    async fn every_key_id_column_is_decrypted() {
        let db = crate::db::connect("sqlite::memory:", 1).await.unwrap();
        for table in TABLES.iter().filter(|t| **t != "plugin_keys") {
            let columns: Vec<String> =
                sqlx::query_scalar("SELECT name FROM pragma_table_info($1)").bind(*table).fetch_all(&db).await.unwrap();
            for column in columns.iter().filter(|c| c.ends_with("key_id")) {
                assert!(
                    ENCRYPTED.iter().any(|e| e.table == *table && e.key_id == column),
                    "{table}.{column} names a secrets key: add its values to db_copy::ENCRYPTED"
                );
            }
        }
        db.close().await;
    }

    /// Values of a storage class Kalzit does not write into a column kind fail the copy.
    #[tokio::test]
    async fn unexpected_values_fail() {
        let mut conn = SqliteConnection::connect("sqlite::memory:").await.unwrap();
        let row = sqlx::query("SELECT x'00ff' AS blob, '' AS empty, 5 AS number, 'x' AS text, 1.5 AS real")
            .fetch_one(&mut conn)
            .await
            .unwrap();
        assert_eq!(read(&row, 0, Kind::Bytes).unwrap(), Value::Bytes(Some(vec![0, 0xFF])));
        assert_eq!(read(&row, 1, Kind::Bytes).unwrap(), Value::Bytes(Some(Vec::new())));
        assert_eq!(read(&row, 2, Kind::Int).unwrap(), Value::Int(Some(5)));
        assert!(read(&row, 2, Kind::Bytes).is_err());
        assert!(read(&row, 2, Kind::Text).is_err());
        assert!(read(&row, 3, Kind::Int).is_err());
        assert!(read(&row, 0, Kind::Text).is_err());
        assert_eq!(read(&row, 4, Kind::Float).unwrap(), Value::Float(Some(1.5)));
        assert_eq!(read(&row, 2, Kind::Float).unwrap(), Value::Float(Some(5.0)));
        assert!(read(&row, 3, Kind::Float).is_err());
        assert!(read(&row, 4, Kind::Int).is_err());
        conn.close().await.unwrap();
    }

    #[test]
    fn identifiers_are_quoted() {
        assert_eq!(ident("users"), "\"users\"");
        assert_eq!(ident("a\"b"), "\"a\"\"b\"");
    }
}
