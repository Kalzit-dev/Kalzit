//! Presence: who has a dashboard open right now (docs/api/live.md, "Presence").
//!
//! A person is present through a live connection that joined the dashboard (`routes::live`), and
//! only as long as it lasts: nothing is written down as history and nothing is audited. One
//! server keeps everything in memory. Several servers on one database share the rows of the table
//! `presence`, written only while other servers run, renewed every `HEARTBEAT` and ignored
//! `EXPIRY` after their last renewal; a change travels as a notification without a row
//! (`cluster::Signal`).
//!
//! What a connection is told is worked out here for each of them (`Presence::view`): a person
//! who does not want to be shown, whom they see instead, and panels only an editor knows of.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::http::StatusCode;
use tokio::sync::{Notify, watch};

use crate::app::AppState;
use crate::authz::{OrgCtx, Permission, Resource, check_resource};
use crate::cluster::Signal;
use crate::error::{ApiError, ApiResult};
use crate::locks::MutexExt;
use crate::shapes::{PresenceState, PresentPerson};

pub const ENABLED: &str = "collaboration.presence_enabled";
pub const IDLE_MINUTES: &str = "collaboration.presence_idle_minutes";
pub const ORG_ENABLED: &str = "collaboration.org_presence_enabled";

/// How often a server renews the rows of its connections, and how long others believe them.
const HEARTBEAT: Duration = Duration::from_secs(20);
const EXPIRY_MS: i64 = 45_000;
/// Changes within this time are written together.
const GATHER: Duration = Duration::from_millis(200);
/// The most changes kept for the other servers while the database does not answer.
const MAX_PENDING: usize = 10_000;
/// At most this many people are named; the count goes on.
pub const MAX_SHOWN: usize = 50;

/// One connection on a dashboard.
#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub user_id: String,
    pub name: String,
    /// The person does not want to be shown (`profile_details.presence_hidden`).
    pub hidden: bool,
    pub state: PresenceState,
    /// Since when the connection is in `state`.
    pub since: i64,
    /// When the connection joined.
    pub arrived: i64,
    pub idle_since: Option<i64>,
    pub panel_id: Option<String>,
    pub phone: bool,
}

/// Whether `viewer` is told about `other`. Someone who is not shown sees nobody and is seen by
/// nobody, except among those who edit the same dashboard: they would overwrite each other.
fn sees(viewer: &Entry, other: &Entry) -> bool {
    let together = viewer.state == PresenceState::Editing && other.state == PresenceState::Editing;
    viewer.user_id == other.user_id || together || !(viewer.hidden || other.hidden)
}

#[derive(Default)]
struct Room {
    /// The saved version `panels` was read from.
    version: i64,
    panels: Arc<BTreeSet<String>>,
    here: BTreeMap<String, Entry>,
    /// Connections of the other servers, as last read.
    elsewhere: Vec<Entry>,
    changed: watch::Sender<()>,
}

/// Who is present on this server's dashboards, in `AppState`.
#[derive(Default)]
pub struct Presence {
    rooms: Mutex<HashMap<String, Room>>,
    pending: Mutex<Pending>,
    work: Notify,
}

/// What `share` still has to pass on. Nothing is noted while nobody shares: a single server, or
/// one that did not register with the others.
#[derive(Default)]
struct Pending {
    sharing: bool,
    /// Connections (with their dashboard) whose rows are to be written or removed.
    unwritten: HashMap<String, String>,
    /// Dashboards whose rows another server changed.
    unread: BTreeSet<String>,
    /// More than `MAX_PENDING` came together: everything is written and read again instead.
    everything: bool,
}

impl Pending {
    fn note(&mut self, add: impl FnOnce(&mut Self)) {
        if !self.sharing || self.everything {
            return;
        }
        if self.unwritten.len() + self.unread.len() >= MAX_PENDING {
            *self = Self { sharing: true, everything: true, ..Self::default() };
        } else {
            add(self);
        }
    }
}

/// `Pending::sharing` while the sharing task runs, whichever way it ends.
struct Sharing(Arc<Presence>);

impl Sharing {
    fn begin(presence: &Arc<Presence>) -> Self {
        presence.pending.lock_or_recover().sharing = true;
        Self(presence.clone())
    }
}

impl Drop for Sharing {
    fn drop(&mut self) {
        *self.0.pending.lock_or_recover() = Pending::default();
    }
}

/// What a connection may know about the dashboard it joins, read from the database.
pub struct Admission {
    pub hidden: bool,
    pub may_edit: bool,
    version: i64,
    /// `None` when the version is the one already known.
    panels: Option<BTreeSet<String>>,
}

impl Admission {
    /// Of a reader of a dashboard without panels, for tests that have no dashboard to read.
    #[doc(hidden)]
    pub fn for_tests() -> Self {
        Self { hidden: false, may_edit: false, version: 1, panels: Some(BTreeSet::new()) }
    }
}

/// A connection's place on a dashboard; dropping it leaves.
pub struct Place {
    presence: Arc<Presence>,
    pub dashboard_id: String,
    connection: String,
}

impl Drop for Place {
    fn drop(&mut self) {
        let mut rooms = self.presence.rooms.lock_or_recover();
        if let Some(room) = rooms.get_mut(&self.dashboard_id) {
            room.here.remove(&self.connection);
            if room.here.is_empty() {
                rooms.remove(&self.dashboard_id);
            } else {
                room.changed.send_replace(());
            }
        }
        drop(rooms);
        self.presence.write(&self.connection, &self.dashboard_id);
    }
}

/// How the people on a dashboard look to one connection.
#[derive(Clone, Debug, PartialEq)]
pub struct View {
    pub people: Vec<PresentPerson>,
    pub total: u32,
    pub hidden: bool,
}

/// Whether presence is on for the organization: the server's switch decides first.
pub async fn enabled(state: &AppState, org_id: &str) -> ApiResult<bool> {
    let server = crate::settings::get(state, ENABLED).await?.as_bool().unwrap_or(false);
    Ok(server && crate::settings::get_org(state, org_id, ORG_ENABLED).await?.as_bool().unwrap_or(false))
}

/// After how long without anything done the browser reports a person as idle.
pub async fn idle_after_ms(state: &AppState) -> ApiResult<u64> {
    Ok(crate::settings::get(state, IDLE_MINUTES).await?.as_u64().unwrap_or(5) * 60_000)
}

/// Checks that the caller may be present on `dashboard_id`: presence is on and they may read the
/// dashboard, which is not in the trash.
pub async fn admit(state: &AppState, ctx: &OrgCtx, dashboard_id: &str) -> ApiResult<Admission> {
    if !enabled(state, &ctx.org_id).await? {
        return Err(ApiError::new(StatusCode::CONFLICT, "conflict", "presence is off").because("live.presence_off"));
    }
    let row: Option<(Option<i64>, i64)> =
        sqlx::query_as("SELECT deleted_at, version FROM dashboards WHERE org_id = $1 AND id = $2")
            .bind(&ctx.org_id)
            .bind(dashboard_id)
            .fetch_optional(&state.db)
            .await?;
    let Some((deleted_at, version)) = row else { return Err(ApiError::not_found()) };
    let resource = Resource::Dashboard(dashboard_id);
    check_resource(&state.db, ctx, Permission::DashboardsRead, resource).await?;
    if deleted_at.is_some() {
        return Err(ApiError::not_found());
    }
    let may_edit = match check_resource(&state.db, ctx, Permission::DashboardsWrite, resource).await {
        Ok(()) => true,
        Err(e) if matches!(e.code, "forbidden" | "not_found") => false,
        Err(e) => return Err(e),
    };
    let hidden: Option<(i64,)> = sqlx::query_as("SELECT presence_hidden FROM profile_details WHERE user_id = $1")
        .bind(&ctx.user.id)
        .fetch_optional(&state.db)
        .await?;
    let known = state.presence.rooms.lock_or_recover().get(dashboard_id).is_some_and(|r| r.version == version);
    let panels = if known {
        None
    } else {
        let model = crate::routes::query::readable_model(state, ctx, dashboard_id).await?;
        Some(model.panels.into_iter().map(|p| p.id).collect())
    };
    Ok(Admission { hidden: hidden.is_some_and(|(h,)| h != 0), may_edit, version, panels })
}

impl Presence {
    /// Puts a connection on a dashboard.
    pub fn join(self: &Arc<Self>, dashboard_id: &str, admission: &Admission, entry: Entry) -> Place {
        let place = Place {
            presence: self.clone(),
            dashboard_id: dashboard_id.to_string(),
            connection: uuid::Uuid::now_v7().to_string(),
        };
        let mut rooms = self.rooms.lock_or_recover();
        let room = rooms.entry(dashboard_id.to_string()).or_default();
        let first = room.here.is_empty();
        room.know(admission);
        room.here.insert(place.connection.clone(), entry);
        room.changed.send_replace(());
        drop(rooms);
        if first {
            self.pending.lock_or_recover().note(|p| _ = p.unread.insert(dashboard_id.to_string()));
        }
        self.write(&place.connection, dashboard_id);
        place
    }

    /// Changes a connection's entry; the others hear of it only when it differs.
    pub fn change(&self, place: &Place, admission: Option<&Admission>, change: impl FnOnce(&mut Entry)) {
        let mut rooms = self.rooms.lock_or_recover();
        let Some(room) = rooms.get_mut(&place.dashboard_id) else { return };
        let panels = admission.is_some_and(|a| room.know(a));
        let Some(entry) = room.here.get_mut(&place.connection) else { return };
        let before = entry.clone();
        change(entry);
        let changed = *entry != before;
        if changed || panels {
            room.changed.send_replace(());
        }
        drop(rooms);
        if changed {
            self.write(&place.connection, &place.dashboard_id);
        }
    }

    /// Wakes when `view` may answer something else.
    pub fn watch(&self, place: &Place) -> Option<watch::Receiver<()>> {
        self.rooms.lock_or_recover().get(&place.dashboard_id).map(|r| r.changed.subscribe())
    }

    /// What the connection of `place` is told: itself first of all, then whom it may see.
    pub fn view(&self, dashboard_id: &str, connection: &str) -> Option<View> {
        let rooms = self.rooms.lock_or_recover();
        let room = rooms.get(dashboard_id)?;
        room.view(room.here.get(connection)?)
    }

    fn write(&self, connection: &str, dashboard_id: &str) {
        let mut pending = self.pending.lock_or_recover();
        pending.note(|p| _ = p.unwritten.insert(connection.to_string(), dashboard_id.to_string()));
        drop(pending);
        self.work.notify_one();
    }

    /// Another server changed who is on `dashboard_id`.
    pub fn changed_elsewhere(&self, dashboard_id: &str) {
        if self.rooms.lock_or_recover().contains_key(dashboard_id) {
            self.pending.lock_or_recover().note(|p| _ = p.unread.insert(dashboard_id.to_string()));
            self.work.notify_one();
        }
    }

    /// Any of the dashboards here may have changed on another server.
    pub fn missed(&self) {
        let dashboards: Vec<String> = self.rooms.lock_or_recover().keys().cloned().collect();
        dashboards.iter().for_each(|d| self.changed_elsewhere(d));
    }

    fn set_elsewhere(&self, dashboard_id: &str, entries: Vec<Entry>) {
        if let Some(room) = self.rooms.lock_or_recover().get_mut(dashboard_id)
            && room.elsewhere != entries
        {
            room.elsewhere = entries;
            room.changed.send_replace(());
        }
    }

    /// Changes kept for the other servers.
    #[doc(hidden)]
    pub fn pending(&self) -> usize {
        let pending = self.pending.lock_or_recover();
        pending.unwritten.len() + pending.unread.len()
    }

    fn entries(&self) -> Vec<(String, String, Entry)> {
        let rooms = self.rooms.lock_or_recover();
        rooms
            .iter()
            .flat_map(|(dashboard, room)| room.here.iter().map(|(c, e)| (c.clone(), dashboard.clone(), e.clone())))
            .collect()
    }
}

impl Place {
    pub fn connection(&self) -> &str {
        &self.connection
    }
}

impl Room {
    /// Takes the saved panels of a newer version; whether there were any.
    fn know(&mut self, admission: &Admission) -> bool {
        match &admission.panels {
            Some(panels) if admission.version >= self.version => {
                self.version = admission.version;
                let differs = *self.panels != *panels;
                self.panels = Arc::new(panels.clone());
                differs
            }
            _ => false,
        }
    }

    fn view(&self, viewer: &Entry) -> Option<View> {
        // Several windows of a person are one: editing before watching, idle only when all are.
        let mut people: BTreeMap<&str, (i64, PresentPerson)> = BTreeMap::new();
        let editing = viewer.state == PresenceState::Editing;
        for entry in self.here.values().chain(&self.elsewhere).filter(|e| sees(viewer, e)) {
            // A panel that is not in the saved version is known only to those who edit.
            let panel_id = entry.panel_id.clone().filter(|p| editing || self.panels.contains(p));
            let one = PresentPerson {
                id: entry.user_id.clone(),
                name: entry.name.clone(),
                state: entry.state,
                since: entry.since,
                idle_since: entry.idle_since,
                panel_id,
                phone: entry.phone,
            };
            match people.entry(&entry.user_id) {
                std::collections::btree_map::Entry::Vacant(v) => {
                    v.insert((entry.arrived, one));
                }
                std::collections::btree_map::Entry::Occupied(mut o) => {
                    let (arrived, so_far) = o.get_mut();
                    *arrived = (*arrived).min(entry.arrived);
                    merge(so_far, one);
                }
            }
        }
        let total = people.len() as u32;
        let mut people: Vec<(i64, PresentPerson)> = people.into_values().collect();
        // Editors first, then the latest arrivals; the viewer is never cut off.
        people.sort_by_key(|(arrived, p)| {
            (p.id != viewer.user_id, p.state != PresenceState::Editing, -arrived, p.id.clone())
        });
        people.truncate(MAX_SHOWN);
        Some(View { people: people.into_iter().map(|(_, p)| p).collect(), total, hidden: viewer.hidden })
    }
}

/// Adds another window of the same person.
fn merge(a: &mut PresentPerson, b: PresentPerson) {
    let phone = a.phone && b.phone;
    let idle_since = a.idle_since.zip(b.idle_since).map(|(x, y)| x.max(y));
    // The window that says more: one that edits, then one where something is done, then the
    // one opened last.
    let rank = |p: &PresentPerson| (p.state == PresenceState::Editing, p.idle_since.is_none(), p.since);
    let since = (a.state == b.state).then(|| a.since.min(b.since));
    if rank(&b) > rank(a) {
        *a = b;
    }
    a.since = since.unwrap_or(a.since);
    a.phone = phone;
    a.idle_since = idle_since;
}

#[derive(sqlx::FromRow)]
struct Row {
    dashboard_id: String,
    user_id: String,
    name: String,
    hidden: i64,
    editing: i64,
    since_ms: i64,
    joined_ms: i64,
    idle_since_ms: Option<i64>,
    panel_id: Option<String>,
    phone: i64,
}

/// Shares this server's connections with the others on the same PostgreSQL database and reads
/// theirs (`cluster::start`). Without other servers nothing is written.
pub fn start(state: &AppState) {
    let state = state.clone();
    let background = state.background.clone();
    background.spawn(async move {
        let stopping = state.background.stopping();
        let _sharing = Sharing::begin(&state.presence);
        let mut beat = tokio::time::interval_at(tokio::time::Instant::now(), HEARTBEAT);
        beat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        // Whether rows of this server may be in the table.
        let mut written = false;
        loop {
            let full = tokio::select! {
                () = stopping.cancelled() => return,
                () = state.presence.work.notified() => {
                    tokio::time::sleep(GATHER).await;
                    false
                }
                _ = beat.tick() => true,
            };
            let round = crate::panic_log::caught("sharing who is present", share(&state, full, &mut written)).await;
            if let Some(Err(e)) = round {
                // The next heartbeat writes and reads everything again.
                tracing::debug!("sharing who is present: {e}");
            }
        }
    });
}

async fn share(state: &AppState, full: bool, written: &mut bool) -> Result<(), sqlx::Error> {
    let presence = &state.presence;
    let own = state.cluster.id();
    let pending = Pending { sharing: true, ..Pending::default() };
    let Pending { unwritten: changes, mut unread, everything, .. } =
        std::mem::replace(&mut *presence.pending.lock_or_recover(), pending);
    if !state.cluster.has_peers() {
        if *written {
            sqlx::query("DELETE FROM presence WHERE instance_id = $1").bind(own).execute(&state.db).await?;
            *written = false;
        }
        let joined: BTreeSet<String> = presence.rooms.lock_or_recover().keys().cloned().collect();
        joined.iter().for_each(|d| presence.set_elsewhere(d, Vec::new()));
        return Ok(());
    }
    let now = state.cluster.db_now(&state.db).await?;
    let mut touched: BTreeSet<String> = changes.values().cloned().collect();
    if full || everything || !*written {
        // Everything again, so a change that could not be written before is made up for.
        let entries = presence.entries();
        let mut tx = crate::db::begin(&state.db).await?;
        sqlx::query("DELETE FROM presence WHERE instance_id = $1 OR seen_at < $2")
            .bind(own)
            .bind(now - EXPIRY_MS)
            .execute(&mut *tx)
            .await?;
        for (connection, dashboard, entry) in &entries {
            insert(&mut tx, own, connection, dashboard, entry, now).await?;
        }
        crate::db::commit(tx).await?;
        if everything || !*written {
            touched.extend(entries.into_iter().map(|(_, dashboard, _)| dashboard));
        }
        *written = true;
        unread.extend(presence.rooms.lock_or_recover().keys().cloned());
    } else if !changes.is_empty() {
        let entries: HashMap<String, Entry> = presence.entries().into_iter().map(|(c, _, e)| (c, e)).collect();
        let mut tx = crate::db::begin(&state.db).await?;
        for (connection, dashboard) in &changes {
            sqlx::query("DELETE FROM presence WHERE id = $1").bind(connection).execute(&mut *tx).await?;
            if let Some(entry) = entries.get(connection) {
                insert(&mut tx, own, connection, dashboard, entry, now).await?;
            }
        }
        crate::db::commit(tx).await?;
    }
    for dashboard in touched {
        state.cluster.signal(&state.db, &Signal::Presence(dashboard)).await?;
    }
    if !unread.is_empty() {
        read(state, own, now, &unread).await?;
    }
    Ok(())
}

/// Writes a connection's row, unless its dashboard or person was deleted meanwhile.
async fn insert(
    conn: &mut sqlx::AnyConnection,
    own: &str,
    connection: &str,
    dashboard: &str,
    entry: &Entry,
    now: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO presence (id, dashboard_id, user_id, instance_id, hidden, editing, since_ms, joined_ms, \
         idle_since_ms, panel_id, phone, seen_at) SELECT $1, d.id, u.id, $4, $5, $6, $7, $8, $9, $10, $11, $12 \
         FROM dashboards d, users u WHERE d.id = $2 AND u.id = $3",
    )
    .bind(connection)
    .bind(dashboard)
    .bind(&entry.user_id)
    .bind(own)
    .bind(i64::from(entry.hidden))
    .bind(i64::from(entry.state == PresenceState::Editing))
    .bind(entry.since)
    .bind(entry.arrived)
    .bind(entry.idle_since)
    .bind(&entry.panel_id)
    .bind(i64::from(entry.phone))
    .bind(now)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Reads the other servers' connections on `dashboards`.
async fn read(state: &AppState, own: &str, now: i64, dashboards: &BTreeSet<String>) -> Result<(), sqlx::Error> {
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT p.dashboard_id, p.user_id, u.name, p.hidden, p.editing, p.since_ms, p.joined_ms, p.idle_since_ms, \
         p.panel_id, p.phone FROM presence p JOIN users u ON u.id = p.user_id \
         WHERE p.instance_id <> $1 AND p.seen_at >= $2 ORDER BY p.id",
    )
    .bind(own)
    .bind(now - EXPIRY_MS)
    .fetch_all(&state.db)
    .await?;
    let mut by_dashboard: HashMap<String, Vec<Entry>> = HashMap::new();
    for row in rows.into_iter().filter(|r| dashboards.contains(&r.dashboard_id)) {
        by_dashboard.entry(row.dashboard_id).or_default().push(Entry {
            user_id: row.user_id,
            name: row.name,
            hidden: row.hidden != 0,
            state: if row.editing != 0 { PresenceState::Editing } else { PresenceState::Watching },
            since: row.since_ms,
            arrived: row.joined_ms,
            idle_since: row.idle_since_ms,
            panel_id: row.panel_id,
            phone: row.phone != 0,
        });
    }
    for dashboard in dashboards {
        state.presence.set_elsewhere(dashboard, by_dashboard.remove(dashboard).unwrap_or_default());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_are_kept_only_for_a_running_drain_and_never_without_a_bound() {
        let presence = Arc::new(Presence::default());
        let come_and_go = |n: usize| {
            for i in 0..n {
                let entry = Entry {
                    user_id: "u".into(),
                    name: "U".into(),
                    hidden: false,
                    state: PresenceState::Watching,
                    since: 1,
                    arrived: 1,
                    idle_since: None,
                    panel_id: None,
                    phone: false,
                };
                drop(presence.join(&format!("d{i}"), &Admission::for_tests(), entry));
            }
        };
        come_and_go(50);
        assert_eq!(presence.pending(), 0, "nobody shares");
        let sharing = Sharing::begin(&presence);
        come_and_go(3);
        assert_eq!(presence.pending(), 6, "three connections on three dashboards");
        come_and_go(MAX_PENDING);
        assert!(presence.pending.lock().unwrap().everything);
        assert_eq!(presence.pending(), 0);
        drop(sharing);
        come_and_go(1);
        assert_eq!((presence.pending(), presence.pending.lock().unwrap().everything), (0, false));
        assert!(presence.rooms.lock().unwrap().is_empty());
    }

    fn entry(user: &str, state: PresenceState, since: i64) -> Entry {
        Entry {
            user_id: user.into(),
            name: user.to_uppercase(),
            hidden: false,
            state,
            since,
            arrived: since,
            idle_since: None,
            panel_id: None,
            phone: false,
        }
    }

    use PresenceState::{Editing, Watching};

    fn room(entries: &[Entry]) -> Room {
        let mut room = Room { panels: Arc::new(BTreeSet::from(["p1".into()])), ..Room::default() };
        for (i, e) in entries.iter().enumerate() {
            room.here.insert(i.to_string(), e.clone());
        }
        room
    }

    fn seen(room: &Room, viewer: &Entry) -> Vec<String> {
        room.view(viewer).unwrap().people.into_iter().map(|p| p.id).collect()
    }

    #[test]
    fn editors_come_first_then_the_latest_arrivals() {
        let all = [entry("me", Watching, 1), entry("a", Watching, 2), entry("b", Watching, 3), entry("c", Editing, 1)];
        assert_eq!(seen(&room(&all), &all[0]), ["me", "c", "b", "a"]);
    }

    #[test]
    fn someone_who_is_not_shown_meets_others_only_while_both_edit() {
        let hidden = Entry { hidden: true, ..entry("h", Editing, 1) };
        let (editor, viewer) = (entry("e", Editing, 2), entry("v", Watching, 3));
        let all = room(&[hidden.clone(), editor.clone(), viewer.clone()]);
        assert_eq!(seen(&all, &viewer), ["v", "e"]);
        assert_eq!(all.view(&viewer).unwrap().total, 2, "the count does not give them away");
        assert_eq!(seen(&all, &editor), ["e", "h", "v"]);
        assert_eq!(seen(&all, &hidden), ["h", "e"]);
        let watching = Entry { state: Watching, ..hidden };
        let all = room(&[watching.clone(), editor.clone(), viewer]);
        assert_eq!(seen(&all, &watching), ["h"]);
        assert_eq!(seen(&all, &editor), ["e", "v"]);
    }

    #[test]
    fn a_panel_that_is_not_saved_is_named_to_editors_only() {
        let at = |p: &str| Entry { panel_id: Some(p.into()), ..entry("e", Editing, 1) };
        let (viewer, other) = (entry("v", Watching, 2), entry("o", Editing, 3));
        let panel = |room: &Room, viewer: &Entry| {
            room.view(viewer).unwrap().people.into_iter().find(|p| p.id == "e").unwrap().panel_id
        };
        let fresh = room(&[at("new"), viewer.clone(), other.clone()]);
        assert_eq!(panel(&fresh, &viewer), None);
        assert_eq!(panel(&fresh, &other).as_deref(), Some("new"));
        assert_eq!(panel(&room(&[at("p1"), viewer.clone()]), &viewer).as_deref(), Some("p1"));
    }

    #[test]
    fn several_windows_are_one_person() {
        let idle = Entry { idle_since: Some(9), phone: true, ..entry("a", Watching, 1) };
        let edits = Entry { panel_id: Some("p1".into()), ..entry("a", Editing, 5) };
        let me = entry("me", Watching, 1);
        let view = room(&[idle.clone(), edits, me.clone()]).view(&me).unwrap();
        assert_eq!(view.total, 2);
        let a = &view.people[1];
        assert_eq!((a.state, a.since, a.idle_since, a.phone), (Editing, 5, None, false));
        assert_eq!(a.panel_id.as_deref(), Some("p1"));
        let later = Entry { idle_since: Some(12), ..idle.clone() };
        let view = room(&[idle, later, me.clone()]).view(&me).unwrap();
        assert_eq!((view.people[1].idle_since, view.people[1].phone), (Some(12), true));
    }

    #[test]
    fn at_most_fifty_are_named_and_all_are_counted() {
        let mut all: Vec<Entry> = (0..60).map(|i| entry(&format!("u{i:02}"), Watching, i)).collect();
        all.push(entry("me", Watching, -1));
        let view = room(&all).view(&all[60]).unwrap();
        assert_eq!((view.people.len(), view.total), (MAX_SHOWN, 61));
        assert_eq!(view.people[0].id, "me");
    }
}
