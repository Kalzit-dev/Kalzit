//! Live updates over a WebSocket: `GET /orgs/{orgId}/live` (docs/api/live.md).
//!
//! The handshake needs the session cookie and an `Origin` of this server (or none, as from a
//! non-browser client). A subscription is a panel's stored queries, for whoever may read the
//! dashboard, or free queries, which need `datasources:query` on each source; both are authorized
//! when subscribing and again every `Limits::recheck`, so a revoked session, membership or right
//! ends them. Results come from shared feeds (`crate::live`); a connection forwards each feed it
//! follows once, however many of its subscriptions share it.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use axum::Extension;
use axum::extract::State;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::http::{HeaderMap, Method};
use axum::response::Response;
use futures_util::{SinkExt, StreamExt};
use serde_json::Value;
use tokio::sync::{Notify, mpsc, watch};
use tokio::time::Instant;

use super::query::{PanelRun, check_variables, panel_run, unreadable_refs};
use super::table::{RouteDef, route};
use crate::app::AppState;
use crate::auth::session;
use crate::authz::{Access, DatasourceAccess, OrgCtx, Permission};
use crate::datasources::{api_error_body, check_interval, check_items, check_range};
use crate::error::{ApiError, ApiResult};
use crate::live::{FeedState, Hold, Limits, MAX_REFRESH, RangeRule, Slot, Spec};
use crate::net::RequestInfo;
use crate::presence::{self, Place};
use crate::selection::Asked;
use crate::shapes::{
    ErrorBody, LiveComments, LiveDoing, LiveJoin, LiveMessage, LiveSubscribe, LiveUnsubscribe, PresenceState,
};

pub fn routes() -> Vec<RouteDef> {
    // Membership by the access layer; every subscription is authorized in the handler.
    vec![route(Method::GET, "/orgs/{orgId}/live", Access::OrgMember, live).long_running()]
}

/// The largest message a client may send.
const MAX_MESSAGE_BYTES: usize = 256 * 1024;
/// The longest `lastMs`: a hundred years.
const MAX_LAST_MS: u64 = 100 * 365 * 24 * 3_600_000;
const MAX_ID_CHARS: usize = 64;
/// Kept per connection for reading; client messages are short.
const READ_BUFFER_BYTES: usize = 16 * 1024;
/// A window tells the others at most this often what is done in it; of several changes in
/// between, the last one counts.
const DOING_EVERY: Duration = Duration::from_secs(1);
/// A connection joins this many dashboards at once, then one per `JOIN_EVERY`.
const JOIN_BURST: u32 = 5;
const JOIN_EVERY: Duration = Duration::from_secs(1);
/// Arrivals and changes within this time reach a client in one message.
const PRESENCE_EVERY: Duration = Duration::from_millis(200);

/// Close codes, next to the reason in `closing` and in the close frame.
const CLOSE_GOING_AWAY: u16 = 1001;
const CLOSE_INTERNAL: u16 = 1011;
const CLOSE_UNAUTHENTICATED: u16 = 4001;
const CLOSE_FORBIDDEN: u16 = 4003;
const CLOSE_IDLE: u16 = 4008;
const CLOSE_SLOW: u16 = 4009;
const CLOSE_TOO_MANY: u16 = 4029;

async fn live(
    State(state): State<AppState>,
    Extension(ctx): Extension<OrgCtx>,
    info: Option<Extension<RequestInfo>>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> ApiResult<Response> {
    crate::net::check_origin(&state, &headers, info.as_ref().map(|i| &i.0))?;
    let token =
        session::read_cookie(&headers, info.as_ref().is_some_and(|i| i.https)).ok_or_else(ApiError::unauthenticated)?;
    // Refusals are sent over the socket: a browser does not show a failed handshake's answer.
    let max = crate::settings::get(&state, crate::live::MAX_CONNECTIONS).await?.as_u64();
    let max = max.map_or(crate::live::DEFAULT_CONNECTIONS, |m| m as usize);
    let admitted = state.live.admit(&ctx.user.id, &ctx.org_id, max);
    let address = info.as_ref().map(|i| i.client_ip.to_string());
    Ok(ws.max_message_size(MAX_MESSAGE_BYTES).read_buffer_size(READ_BUFFER_BYTES).on_upgrade(
        move |socket| async move {
            match admitted {
                Ok(slot) => Connection::new(state, token, address, ctx, slot).run(socket).await,
                Err(e) => {
                    let code = if e.code == "rate_limited"
                        || e.reason.as_ref().is_some_and(|r| r.code == "live.server_busy")
                    {
                        CLOSE_TOO_MANY
                    } else {
                        CLOSE_GOING_AWAY
                    };
                    let (mut sink, _) = socket.split();
                    let timeout = state.live.limits().send_timeout;
                    close(&mut sink, code, api_error_body(e), timeout).await;
                }
            }
        },
    ))
}

/// Why a connection ends: its close code and what the `closing` message says.
struct Close(u16, Box<ErrorBody>);

fn close_with(code: u16, e: ApiError) -> Close {
    Close(code, Box::new(api_error_body(e)))
}

fn unauthenticated() -> Close {
    close_with(CLOSE_UNAUTHENTICATED, ApiError::unauthenticated().because("live.unauthenticated"))
}

fn no_longer_member() -> Close {
    close_with(
        CLOSE_FORBIDDEN,
        ApiError::forbidden("no longer a member of this organization").because("live.forbidden"),
    )
}

fn check_failed() -> ApiError {
    ApiError::busy().because("live.check_failed")
}

type Sink = futures_util::stream::SplitSink<WebSocket, Message>;

/// Sends `closing` and the close frame; a client that does not take them in time is left.
async fn close(sink: &mut Sink, code: u16, error: ErrorBody, timeout: std::time::Duration) {
    let reason = error.reason.clone().unwrap_or_else(|| error.code.clone());
    let text = serde_json::to_string(&LiveMessage::Closing { error }).unwrap_or_default();
    let _ = tokio::time::timeout(timeout, async {
        sink.send(Message::Text(text.into())).await?;
        sink.send(Message::Close(Some(CloseFrame { code, reason: Utf8Bytes::from(reason) }))).await
    })
    .await;
}

/// A text message of `msg`.
fn text(msg: &LiveMessage) -> Message {
    Message::Text(serde_json::to_string(msg).unwrap_or_default().into())
}

/// The outgoing queue of a connection; one message too many marks the client as slow.
#[derive(Clone)]
struct Out {
    tx: mpsc::Sender<Message>,
    overflow: Arc<Notify>,
}

impl Out {
    /// Queues `msg`; false when the queue is full (the connection then closes) or gone.
    fn push(&self, msg: Message) -> bool {
        match self.tx.try_send(msg) {
            Ok(()) => true,
            Err(mpsc::error::TrySendError::Full(_)) => {
                self.overflow.notify_one();
                false
            }
            Err(mpsc::error::TrySendError::Closed(_)) => false,
        }
    }
}

/// The `status` message of a feed state, once it has a mode.
fn status_message(feed: &str, refresh_ms: u64, state: &FeedState) -> Option<Message> {
    let mode = state.mode?;
    let reason = state.reason.map(str::to_string);
    Some(text(&LiveMessage::Status { feed: feed.to_string(), mode, refresh_ms, reason }))
}

/// Sends a feed's status and results to the connection until the feed ends (`ended` then names it
/// with the error) or the queue is gone. The result message is the feed's own, shared by every
/// connection.
async fn forward(
    feed: String,
    refresh_ms: u64,
    mut rx: watch::Receiver<FeedState>,
    out: Out,
    ended: mpsc::UnboundedSender<(String, ErrorBody)>,
) {
    let mut sent_status = None;
    let mut sent_seq = 0;
    loop {
        let state = rx.borrow_and_update().clone();
        if let Some(error) = state.failed {
            let _ = ended.send((feed, error));
            return;
        }
        if state.mode.is_some() && sent_status != Some((state.mode, state.reason)) {
            sent_status = Some((state.mode, state.reason));
            if let Some(msg) = status_message(&feed, refresh_ms, &state)
                && !out.push(msg)
            {
                return;
            }
        }
        if let Some(published) = &state.results
            && published.seq != sent_seq
        {
            sent_seq = published.seq;
            if !out.push(Message::Text(published.message.clone())) {
                return;
            }
        }
        if rx.changed().await.is_err() {
            return;
        }
    }
}

/// A feed this connection follows, forwarded once for all its subscriptions.
struct Followed {
    hold: Hold,
    forward: tokio::task::AbortHandle,
}

impl Drop for Followed {
    fn drop(&mut self) {
        self.forward.abort();
    }
}

struct Subscription {
    request: LiveSubscribe,
    feed: String,
    /// Checks in a row that could not be done.
    failures: u32,
}

/// A dashboard this connection is present on (`crate::presence`).
struct Joined {
    /// Dropped first: whoever left is told nothing more.
    forward: tokio::task::AbortHandle,
    place: Place,
    may_edit: bool,
    /// What was said last and waits for its turn (`Connection::told`).
    waiting: Option<LiveDoing>,
    failures: u32,
}

impl Drop for Joined {
    fn drop(&mut self) {
        self.forward.abort();
    }
}

/// Lets something happen `JOIN_BURST` times at once, then once per `JOIN_EVERY`.
struct Pace {
    /// When those so far would have come at one per `JOIN_EVERY`.
    until: Instant,
}

impl Default for Pace {
    fn default() -> Self {
        Self { until: Instant::now() }
    }
}

impl Pace {
    fn take(&mut self) -> ApiResult<()> {
        let now = Instant::now();
        let next = self.until.max(now) + JOIN_EVERY;
        let wait = next.saturating_duration_since(now + JOIN_EVERY * JOIN_BURST);
        if !wait.is_zero() {
            let seconds = wait.as_secs() + 1;
            return Err(ApiError::rate_limited("too many dashboards in a short time", Duration::from_secs(seconds))
                .because("live.joins_too_fast")
                .param("seconds", seconds));
        }
        self.until = next;
        Ok(())
    }
}

/// Whether a connection that follows the dashboards `followed` may follow `dashboard_id` as well.
fn check_dashboard(followed: &[&str], dashboard_id: &str, max: usize) -> ApiResult<()> {
    if followed.contains(&dashboard_id) {
        let e = ApiError::validation("this connection follows the dashboard already");
        return Err(e.because("live.already_joined"));
    }
    if followed.len() >= max {
        let e = ApiError::validation(format!("at most {max} dashboards per connection"));
        return Err(e.because("live.too_many_joined").param("max", max));
    }
    Ok(())
}

/// A dashboard whose comments this connection hears about (`crate::comments`).
struct Commented {
    dashboard_id: String,
    failures: u32,
}

/// Sends who is on a dashboard to the connection whenever it looks different to it.
async fn forward_presence(
    id: String,
    presence: Arc<presence::Presence>,
    dashboard_id: String,
    connection: String,
    mut changed: watch::Receiver<()>,
    out: Out,
) {
    let mut sent = None;
    loop {
        changed.borrow_and_update();
        let Some(view) = presence.view(&dashboard_id, &connection) else { return };
        if sent.as_ref() != Some(&view) {
            sent = Some(view.clone());
            let presence::View { people, total, hidden } = view;
            if !out.push(text(&LiveMessage::Presence { id: id.clone(), people, total, hidden })) {
                return;
            }
        }
        if changed.changed().await.is_err() {
            return;
        }
        tokio::time::sleep(PRESENCE_EVERY).await;
    }
}

struct Connection {
    state: AppState,
    token: String,
    /// The client's address, for the audit entries of server-admin reach.
    address: Option<String>,
    org_id: String,
    user_id: String,
    limits: Limits,
    subscriptions: HashMap<String, Subscription>,
    followed: HashMap<String, Followed>,
    joined: HashMap<String, Joined>,
    commented: HashMap<String, Commented>,
    /// When the others last heard from this connection, on whatever dashboard and by joining too:
    /// leaving and joining again gives no earlier turn.
    told: Instant,
    /// How often it joins dashboards and asks for their comments, whatever it left meanwhile.
    join_pace: Pace,
    comments_pace: Pace,
    /// Checks of the session in a row that could not be done.
    failures: u32,
    ended_tx: mpsc::UnboundedSender<(String, ErrorBody)>,
    slot: Slot,
}

/// Why the caller's context could not be built again.
enum CtxError {
    /// The session or the membership ended: the connection closes.
    Ended(Close),
    /// A database error; tried again later.
    Failed(ApiError),
}

impl Connection {
    fn new(state: AppState, token: String, address: Option<String>, ctx: OrgCtx, slot: Slot) -> Self {
        let limits = state.live.limits();
        Self {
            state,
            token,
            address,
            org_id: ctx.org_id,
            user_id: ctx.user.id,
            limits,
            subscriptions: HashMap::new(),
            followed: HashMap::new(),
            joined: HashMap::new(),
            commented: HashMap::new(),
            told: Instant::now(),
            join_pace: Pace::default(),
            comments_pace: Pace::default(),
            failures: 0,
            ended_tx: mpsc::unbounded_channel().0,
            slot,
        }
    }

    /// The caller as of now: the session still valid and the same user, still a member, with
    /// the current permissions.
    async fn fresh_ctx(&self) -> Result<OrgCtx, CtxError> {
        let s = &self.state;
        let now = s.clock.now_ms();
        let user = session::lookup(&s.read_db, &s.db, &s.touches, &s.config.sessions, now, &self.token)
            .await
            .map_err(CtxError::Failed)?;
        let Some(user) = user.filter(|u| u.id == self.user_id) else { return Err(CtxError::Ended(unauthenticated())) };
        match super::table::session_org_ctx(s, user, self.org_id.clone(), &self.token).await {
            Ok(ctx) if ctx.via_server_admin() => {
                // Recorded as for a request (`auth::server_admin::record_visit`).
                let hash = session::hash_token(&self.token);
                crate::auth::server_admin::record_visit(s, &ctx, &hash, self.address.clone())
                    .await
                    .map_err(CtxError::Failed)?;
                Ok(ctx)
            }
            Ok(ctx) => Ok(ctx),
            Err(e) if e.code == "not_found" => Err(CtxError::Ended(no_longer_member())),
            // The organization's sign-in rules no longer let this session in.
            Err(e) if crate::auth::org_gate::is_gate_error(&e) || crate::auth::server_admin::is_reach_error(&e) => {
                Err(CtxError::Ended(close_with(CLOSE_FORBIDDEN, e)))
            }
            Err(e) => Err(CtxError::Failed(e)),
        }
    }

    async fn run(mut self, socket: WebSocket) {
        let (mut sink, mut stream) = socket.split();
        let (tx, mut rx) = mpsc::channel(self.limits.queue);
        let out = Out { tx, overflow: Arc::new(Notify::new()) };
        let (ended_tx, mut ended_rx) = mpsc::unbounded_channel();
        self.ended_tx = ended_tx;
        let mut stop = self.state.live.stopping();
        let wake = self.slot.wake.clone();
        let mut comments = self.state.comments.listen();
        let start = Instant::now();
        let mut ping = tokio::time::interval_at(start + self.limits.ping, self.limits.ping);
        let mut recheck = tokio::time::interval_at(start + self.limits.recheck, self.limits.recheck);
        // A slow check or send is not made up for with a burst of ticks.
        ping.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        recheck.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut heard = start;
        let mut idle_since = Some(start);
        let ended = loop {
            let idle_at = idle_since.map(|t| t + self.limits.idle);
            let doing_at = self.joined.values().any(|j| j.waiting.is_some()).then(|| self.told + DOING_EVERY);
            tokio::select! {
                biased;
                () = stopped(&mut stop) => {
                    break Some(close_with(CLOSE_GOING_AWAY, crate::live::shutting_down()));
                }
                () = out.overflow.notified() => {
                    let e = ApiError::busy().because("live.slow_client");
                    break Some(close_with(CLOSE_SLOW, e));
                }
                // Before anything more is sent: a session or a right may just have ended.
                () = wake.notified() => {
                    let turn = self.state.clone();
                    let _turn = turn.live.checks.acquire().await;
                    if let Some(close) = self.recheck(&out, false).await {
                        break Some(close);
                    }
                }
                Some(msg) = rx.recv() => {
                    match tokio::time::timeout(self.limits.send_timeout, sink.send(msg)).await {
                        Ok(Ok(())) => {}
                        Ok(Err(_)) => break None,
                        Err(_) => break Some(close_with(CLOSE_SLOW, ApiError::busy().because("live.slow_client"))),
                    }
                }
                Some((feed, error)) = ended_rx.recv() => self.feed_ended(&feed, error, &out),
                incoming = stream.next() => {
                    let msg = match incoming {
                        Some(Ok(msg)) => msg,
                        Some(Err(_)) | None => break None,
                    };
                    heard = Instant::now();
                    match msg {
                        Message::Text(t) => {
                            if let Some(close) = self.handle(t.as_str(), &out).await {
                                break Some(close);
                            }
                        }
                        Message::Binary(_) => {
                            out.push(text(&LiveMessage::Error { id: None, error: invalid("send text messages") }));
                        }
                        Message::Close(_) => break None,
                        Message::Ping(_) | Message::Pong(_) => {}
                    }
                }
                _ = ping.tick() => {
                    if heard.elapsed() > self.limits.silence {
                        break Some(close_with(CLOSE_IDLE, ApiError::busy().because("live.idle_timeout")));
                    }
                    let sent = tokio::time::timeout(self.limits.send_timeout, sink.send(Message::Ping(Default::default())));
                    if !matches!(sent.await, Ok(Ok(()))) {
                        break None;
                    }
                }
                _ = recheck.tick() => {
                    if let Some(close) = self.recheck(&out, true).await {
                        break Some(close);
                    }
                }
                changed = comments.recv(), if !self.commented.is_empty() => {
                    use tokio::sync::broadcast::error::RecvError;
                    match changed {
                        Ok(changed) => self.comments_changed(changed.as_ref(), &out),
                        // Some were missed: any thread may have changed.
                        Err(RecvError::Lagged(_)) => self.comments_changed(None, &out),
                        Err(RecvError::Closed) => break None,
                    }
                }
                () = sleep_until(doing_at) => self.tell_waiting(),
                () = sleep_until(idle_at) => {
                    break Some(close_with(CLOSE_IDLE, ApiError::busy().because("live.idle_timeout")));
                }
            }
            let unused = self.held() == 0;
            idle_since = if unused { idle_since.or(Some(Instant::now())) } else { None };
        };
        // The feeds of this connection stop unless others hold them.
        self.subscriptions.clear();
        self.followed.clear();
        self.joined.clear();
        if let Some(Close(code, error)) = ended {
            close(&mut sink, code, *error, self.limits.send_timeout).await;
        }
    }

    /// One client message. `Some` closes the connection.
    async fn handle(&mut self, raw: &str, out: &Out) -> Option<Close> {
        let value: Value = match serde_json::from_str(raw) {
            Ok(v) => v,
            Err(e) => {
                out.push(text(&LiveMessage::Error { id: None, error: invalid(&e.to_string()) }));
                return None;
            }
        };
        match value.get("type").and_then(Value::as_str) {
            Some("subscribe") => match serde_json::from_value::<LiveSubscribe>(value) {
                Ok(sub) => self.subscribe(sub, out).await,
                Err(e) => {
                    out.push(text(&LiveMessage::Error { id: message_id(raw), error: invalid(&e.to_string()) }));
                    None
                }
            },
            Some("join") => match serde_json::from_value::<LiveJoin>(value) {
                Ok(join) => self.join(join, out).await,
                Err(e) => {
                    out.push(text(&LiveMessage::Error { id: message_id(raw), error: invalid(&e.to_string()) }));
                    None
                }
            },
            Some("comments") => match serde_json::from_value::<LiveComments>(value) {
                Ok(comments) => self.comments(comments, out).await,
                Err(e) => {
                    out.push(text(&LiveMessage::Error { id: message_id(raw), error: invalid(&e.to_string()) }));
                    None
                }
            },
            Some("doing") => {
                match serde_json::from_value::<LiveDoing>(value) {
                    Ok(doing) => self.doing(doing, out),
                    Err(e) => {
                        out.push(text(&LiveMessage::Error { id: message_id(raw), error: invalid(&e.to_string()) }));
                    }
                }
                None
            }
            Some("unsubscribe") => {
                match serde_json::from_value::<LiveUnsubscribe>(value) {
                    Ok(un) => {
                        self.joined.remove(&un.id);
                        self.commented.remove(&un.id);
                        self.remove(&un.id);
                    }
                    Err(e) => {
                        out.push(text(&LiveMessage::Error { id: message_id(raw), error: invalid(&e.to_string()) }));
                    }
                }
                None
            }
            _ => {
                out.push(text(&LiveMessage::Error {
                    id: None,
                    error: invalid("type must be subscribe, unsubscribe, join, doing or comments"),
                }));
                None
            }
        }
    }

    /// Subscriptions of every kind.
    fn held(&self) -> usize {
        self.subscriptions.len() + self.joined.len() + self.commented.len()
    }

    /// Whether the connection takes another subscription or dashboard named `id`.
    fn check_new(&self, id: &str) -> ApiResult<()> {
        if self.subscriptions.contains_key(id) || self.joined.contains_key(id) || self.commented.contains_key(id) {
            let e = ApiError::validation(format!("a subscription {id:?} exists already"));
            return Err(e.because("live.duplicate_id"));
        }
        let max = self.limits.subscriptions_per_connection;
        if self.held() >= max {
            let e = ApiError::validation(format!("at most {max} subscriptions per connection"));
            return Err(e.because("live.too_many_subscriptions").param("max", max));
        }
        Ok(())
    }

    /// Makes the caller present on a dashboard they may read.
    async fn join(&mut self, join: LiveJoin, out: &Out) -> Option<Close> {
        let id = join.id.clone();
        let refuse = |e: ApiError| {
            out.push(text(&LiveMessage::Error { id: Some(id.clone()), error: api_error_body(e) }));
            None
        };
        if let Err(e) = check_id(&id).and_then(|()| check_panel(join.panel_id.as_deref())) {
            return refuse(e);
        }
        if let Err(e) = self.check_new(&id).and_then(|()| {
            let joined: Vec<&str> = self.joined.values().map(|j| j.place.dashboard_id.as_str()).collect();
            check_dashboard(&joined, &join.dashboard_id, self.limits.joins_per_connection)?;
            self.join_pace.take()
        }) {
            return refuse(e);
        }
        let ctx = match self.fresh_ctx().await {
            Ok(ctx) => ctx,
            Err(CtxError::Ended(close)) => return Some(close),
            Err(CtxError::Failed(e)) => return refuse(e),
        };
        let admission = match presence::admit(&self.state, &ctx, &join.dashboard_id).await {
            Ok(admission) => admission,
            Err(e) => return refuse(e),
        };
        let idle_after_ms = match presence::idle_after_ms(&self.state).await {
            Ok(ms) => ms,
            Err(e) => return refuse(e),
        };
        let now = self.state.clock.now_ms();
        let entry = presence::Entry {
            user_id: self.user_id.clone(),
            name: ctx.user.name.clone(),
            hidden: admission.hidden,
            state: allowed(join.state, admission.may_edit),
            since: now,
            arrived: now,
            idle_since: join.idle.then_some(now),
            panel_id: join.panel_id,
            phone: join.phone,
        };
        let place = self.state.presence.join(&join.dashboard_id, &admission, entry);
        self.told = Instant::now();
        out.push(text(&LiveMessage::Joined { id: id.clone(), idle_after_ms }));
        let changed = self.state.presence.watch(&place)?;
        let task = tokio::spawn(forward_presence(
            id.clone(),
            self.state.presence.clone(),
            join.dashboard_id,
            place.connection().to_string(),
            changed,
            out.clone(),
        ));
        let forward = task.abort_handle();
        let may_edit = admission.may_edit;
        self.joined.insert(id, Joined { forward, place, may_edit, waiting: None, failures: 0 });
        None
    }

    /// Lets the connection hear when comments of a dashboard change.
    async fn comments(&mut self, wanted: LiveComments, out: &Out) -> Option<Close> {
        let LiveComments { id, dashboard_id, .. } = wanted;
        let refuse = |id: String, e: ApiError| {
            out.push(text(&LiveMessage::Error { id: Some(id), error: api_error_body(e) }));
            None
        };
        if let Err(e) = check_id(&id).and_then(|()| self.check_new(&id)).and_then(|()| {
            let followed: Vec<&str> = self.commented.values().map(|c| c.dashboard_id.as_str()).collect();
            check_dashboard(&followed, &dashboard_id, self.limits.joins_per_connection)?;
            self.comments_pace.take()
        }) {
            return refuse(id, e);
        }
        let ctx = match self.fresh_ctx().await {
            Ok(ctx) => ctx,
            Err(CtxError::Ended(close)) => return Some(close),
            Err(CtxError::Failed(e)) => return refuse(id, e),
        };
        if let Err(e) = super::comments::check_readable(&self.state, &ctx, &dashboard_id).await {
            return refuse(id, e);
        }
        // The client reads the threads after this, so it misses none that changed before.
        out.push(text(&LiveMessage::Comments { id: id.clone(), thread_id: None }));
        self.commented.insert(id, Commented { dashboard_id, failures: 0 });
        None
    }

    /// Passes a changed thread on (`None`: some thread of any dashboard).
    fn comments_changed(&self, changed: Option<&crate::comments::Changed>, out: &Out) {
        for (id, commented) in &self.commented {
            if changed.is_none_or(|c| c.dashboard_id == commented.dashboard_id) {
                let thread_id = changed.map(|c| c.thread_id.clone());
                out.push(text(&LiveMessage::Comments { id: id.clone(), thread_id }));
            }
        }
    }

    /// Whether the caller may still read the comments of a dashboard.
    async fn recheck_commented(&mut self, ctx: &OrgCtx, id: String, timed: bool, out: &Out) {
        let Some(commented) = self.commented.get_mut(&id) else { return };
        match super::comments::check_readable(&self.state, ctx, &commented.dashboard_id).await {
            Ok(()) => commented.failures = 0,
            Err(e) => {
                let failures = &mut commented.failures;
                if let Some(error) = still_refused(e, failures, timed, self.limits.check_failures, "comments.off") {
                    self.commented.remove(&id);
                    out.push(text(&LiveMessage::Error { id: Some(id), error }));
                }
            }
        }
    }

    /// Something else is done on a joined dashboard; an unknown `id` is ignored, it may just have
    /// been left.
    fn doing(&mut self, doing: LiveDoing, out: &Out) {
        if let Err(e) = check_panel(doing.panel_id.as_deref()) {
            out.push(text(&LiveMessage::Error { id: Some(doing.id), error: api_error_body(e) }));
            return;
        }
        if let Some(joined) = self.joined.get_mut(&doing.id) {
            joined.waiting = Some(doing);
            self.tell_waiting();
        }
    }

    /// Tells the others what waited for its turn (`DOING_EVERY`).
    fn tell_waiting(&mut self) {
        if self.told.elapsed() < DOING_EVERY {
            return;
        }
        let now = self.state.clock.now_ms();
        for joined in self.joined.values_mut() {
            let Some(doing) = joined.waiting.take() else { continue };
            self.told = Instant::now();
            let state = allowed(doing.state, joined.may_edit);
            self.state.presence.change(&joined.place, None, |entry| {
                if entry.state != state {
                    entry.state = state;
                    entry.since = now;
                }
                entry.idle_since = doing.idle.then(|| entry.idle_since.unwrap_or(now));
                entry.panel_id = doing.panel_id;
            });
        }
    }

    /// Whether the caller is still welcome on a joined dashboard, and what others may see.
    async fn recheck_joined(&mut self, ctx: &OrgCtx, id: String, timed: bool, out: &Out) {
        let Some(joined) = self.joined.get_mut(&id) else { return };
        let error = match presence::admit(&self.state, ctx, &joined.place.dashboard_id).await {
            Ok(admission) => {
                joined.failures = 0;
                joined.may_edit = admission.may_edit;
                let now = self.state.clock.now_ms();
                self.state.presence.change(&joined.place, Some(&admission), |entry| {
                    entry.hidden = admission.hidden;
                    entry.name.clone_from(&ctx.user.name);
                    if entry.state != allowed(entry.state, admission.may_edit) {
                        entry.state = PresenceState::Watching;
                        entry.since = now;
                    }
                });
                return;
            }
            Err(e) => {
                let failures = &mut joined.failures;
                match still_refused(e, failures, timed, self.limits.check_failures, "live.presence_off") {
                    Some(error) => error,
                    None => return,
                }
            }
        };
        self.joined.remove(&id);
        out.push(text(&LiveMessage::Error { id: Some(id), error }));
    }

    async fn subscribe(&mut self, request: LiveSubscribe, out: &Out) -> Option<Close> {
        let id = request.id.clone();
        let refuse = |error: ErrorBody| {
            out.push(text(&LiveMessage::Error { id: Some(id.clone()), error }));
            None
        };
        if let Err(e) = self.check_new(&id) {
            return refuse(api_error_body(e));
        }
        let ctx = match self.fresh_ctx().await {
            Ok(ctx) => ctx,
            Err(CtxError::Ended(close)) => return Some(close),
            Err(CtxError::Failed(e)) => return refuse(api_error_body(e)),
        };
        let spec = match resolve(&self.state, &ctx, &request, &self.limits, false).await {
            Ok(spec) => spec,
            Err(e) => return refuse(api_error_body(e)),
        };
        match self.follow(spec, out) {
            Ok(feed) => {
                out.push(text(&LiveMessage::Subscribed { id: id.clone(), feed: feed.clone() }));
                self.subscriptions.insert(id, Subscription { request, feed: feed.clone(), failures: 0 });
                self.resend(&feed, out);
            }
            Err(e) => return refuse(api_error_body(e)),
        }
        None
    }

    /// Follows the feed of `spec` (forwarding it once per connection); answers its id.
    fn follow(&mut self, spec: Spec, out: &Out) -> Result<String, ApiError> {
        let key = spec.key();
        if let Some((id, _)) = self.followed.iter().find(|(_, f)| f.hold.feed.key == key) {
            return Ok(id.clone());
        }
        let hold = self.state.live.hold(&self.state, &self.user_id, spec)?;
        let feed = &hold.feed;
        let task = tokio::spawn(forward(
            feed.id.clone(),
            feed.refresh_ms,
            feed.subscribe(),
            out.clone(),
            self.ended_tx.clone(),
        ));
        let id = feed.id.clone();
        self.followed.insert(id.clone(), Followed { hold, forward: task.abort_handle() });
        Ok(id)
    }

    /// A subscription joining a feed this connection already forwards gets its current status
    /// and result again.
    fn resend(&self, feed: &str, out: &Out) {
        let Some(followed) = self.followed.get(feed) else { return };
        if self.subscriptions.values().filter(|s| s.feed == feed).count() < 2 {
            return;
        }
        let state = followed.hold.feed.subscribe().borrow().clone();
        if let Some(msg) = status_message(feed, followed.hold.feed.refresh_ms, &state) {
            out.push(msg);
        }
        if let Some(published) = state.results {
            out.push(Message::Text(published.message));
        }
    }

    /// Ends a subscription, and the following of its feed when no other subscription uses it.
    fn remove(&mut self, id: &str) {
        let Some(sub) = self.subscriptions.remove(id) else { return };
        if !self.subscriptions.values().any(|s| s.feed == sub.feed) {
            self.followed.remove(&sub.feed);
        }
    }

    /// A feed ended: its subscriptions end with its error.
    fn feed_ended(&mut self, feed: &str, error: ErrorBody, out: &Out) {
        let ids: Vec<String> =
            self.subscriptions.iter().filter(|(_, s)| s.feed == feed).map(|(id, _)| id.clone()).collect();
        for id in ids {
            self.remove(&id);
            out.push(text(&LiveMessage::Error { id: Some(id), error: error.clone() }));
        }
        self.followed.remove(feed);
    }

    /// Ends a subscription with `error`.
    fn end(&mut self, id: String, error: ErrorBody, out: &Out) {
        self.remove(&id);
        out.push(text(&LiveMessage::Error { id: Some(id), error }));
    }

    /// Checks the session, the membership and every subscription again. A subscription the
    /// caller may no longer run ends with `live.forbidden`; one whose queries changed (the
    /// dashboard was edited) moves to the new queries. Checks that cannot be done (database
    /// busy) end what they guard after `Limits::check_failures` in a row, counted only at the
    /// `timed` ones: a row of changes may ask for many checks within a moment.
    async fn recheck(&mut self, out: &Out, timed: bool) -> Option<Close> {
        let ctx = match self.fresh_ctx().await {
            Ok(ctx) => {
                self.failures = 0;
                ctx
            }
            Err(CtxError::Ended(close)) => return Some(close),
            Err(CtxError::Failed(e)) => {
                tracing::debug!("live: access not checked again: {}", e.message);
                self.failures += u32::from(timed);
                if self.failures >= self.limits.check_failures {
                    return Some(close_with(CLOSE_INTERNAL, check_failed()));
                }
                return None;
            }
        };
        let ids: Vec<String> = self.joined.keys().cloned().collect();
        for id in ids {
            self.recheck_joined(&ctx, id, timed, out).await;
        }
        let ids: Vec<String> = self.commented.keys().cloned().collect();
        for id in ids {
            self.recheck_commented(&ctx, id, timed, out).await;
        }
        let ids: Vec<String> = self.subscriptions.keys().cloned().collect();
        for id in ids {
            let Some(sub) = self.subscriptions.get(&id) else { continue };
            let request = sub.request.clone();
            match resolve(&self.state, &ctx, &request, &self.limits, true).await {
                Ok(spec) => {
                    let current = self.followed.get(&sub.feed).map(|f| f.hold.feed.key.clone());
                    if current.as_deref() == Some(spec.key().as_str()) {
                        if let Some(sub) = self.subscriptions.get_mut(&id) {
                            sub.failures = 0;
                        }
                        continue;
                    }
                    // The queries changed: the subscription moves to their feed.
                    self.remove(&id);
                    match self.follow(spec, out) {
                        Ok(feed) => {
                            out.push(text(&LiveMessage::Subscribed { id: id.clone(), feed: feed.clone() }));
                            self.subscriptions.insert(id, Subscription { request, feed: feed.clone(), failures: 0 });
                            self.resend(&feed, out);
                        }
                        Err(e) => {
                            out.push(text(&LiveMessage::Error { id: Some(id), error: api_error_body(e) }));
                        }
                    }
                }
                Err(e) if matches!(e.code, "busy" | "internal") => {
                    let failures = self.subscriptions.get_mut(&id).map(|s| {
                        s.failures += u32::from(timed);
                        s.failures
                    });
                    if failures.unwrap_or(0) >= self.limits.check_failures {
                        self.end(id, api_error_body(check_failed()), out);
                    }
                }
                Err(e) => {
                    let mut error = api_error_body(e);
                    error.reason = Some("live.forbidden".into());
                    error.params = None;
                    self.end(id, error, out);
                }
            }
        }
        None
    }
}

/// What to tell a client whose access to a dashboard was refused at a check; `None` while a check
/// that could not be done may still succeed the next time. `off` is the reason of a switch that
/// was turned off: said as when subscribing.
fn still_refused(e: ApiError, failures: &mut u32, timed: bool, max: u32, off: &str) -> Option<ErrorBody> {
    if matches!(e.code, "busy" | "internal") {
        *failures += u32::from(timed);
        return (*failures >= max).then(|| api_error_body(check_failed()));
    }
    let is_off = e.reason.as_ref().is_some_and(|r| r.code == off);
    let mut error = api_error_body(e);
    if !is_off {
        error.reason = Some("live.forbidden".into());
        error.params = None;
    }
    Some(error)
}

/// Resolves once the server stops.
async fn stopped(stop: &mut watch::Receiver<bool>) {
    let _ = stop.wait_for(|stopping| *stopping).await;
}

async fn sleep_until(at: Option<Instant>) {
    match at {
        Some(at) => tokio::time::sleep_until(at).await,
        None => std::future::pending().await,
    }
}

/// The `id` of a message that did not parse as a whole, so the error can name it.
fn message_id(raw: &str) -> Option<String> {
    let value: Value = serde_json::from_str(raw).ok()?;
    value.get("id").and_then(Value::as_str).map(str::to_string)
}

fn invalid(detail: &str) -> ErrorBody {
    api_error_body(invalid_error(detail))
}

fn invalid_error(detail: &str) -> ApiError {
    ApiError::validation(format!("the message is not valid: {detail}"))
        .because("live.invalid_message")
        .param("detail", detail)
}

fn check_id(id: &str) -> ApiResult<()> {
    if id.is_empty() || id.chars().count() > MAX_ID_CHARS {
        return Err(invalid_error("id needs 1 to 64 characters"));
    }
    Ok(())
}

/// The id of a panel, saved or not: as long as the dashboard model allows, without control
/// characters.
fn check_panel(panel_id: Option<&str>) -> ApiResult<()> {
    let fits = |p: &str| (1..=MAX_ID_CHARS).contains(&p.chars().count()) && !p.chars().any(char::is_control);
    if panel_id.is_some_and(|p| !fits(p)) {
        return Err(invalid_error("panelId is not a panel's id"));
    }
    Ok(())
}

/// Only who may change the dashboard is shown as editing it.
fn allowed(state: PresenceState, may_edit: bool) -> PresenceState {
    if may_edit { state } else { PresenceState::Watching }
}

/// The spec of a subscription, authorized for `ctx`: a panel's stored queries of a dashboard the
/// caller may read, or free queries on sources the caller may query. `again`: the subscription is
/// open and only checked again.
async fn resolve(state: &AppState, ctx: &OrgCtx, sub: &LiveSubscribe, limits: &Limits, again: bool) -> ApiResult<Spec> {
    check_id(&sub.id)?;
    let range = match (sub.time_range, sub.last_ms) {
        (Some(range), None) => RangeRule::Fixed(range),
        (None, Some(ms)) if (1..=MAX_LAST_MS).contains(&ms) => RangeRule::Last(ms),
        (None, Some(_)) => return Err(invalid_error("lastMs must be 1 ms to 100 years")),
        _ => return Err(invalid_error("give either timeRange or lastMs")),
    };
    check_range(range.at(state.clock.now_ms()))?;
    check_interval(sub.interval_ms)?;
    let min = limits.min_refresh.as_millis() as u64;
    let refresh_ms = sub.refresh_ms.unwrap_or(limits.default_refresh.as_millis() as u64);
    let refresh_ms = refresh_ms.clamp(min, (MAX_REFRESH.as_millis() as u64).max(min));
    // A panel's own query options apply to its live runs too; the range keeps its length, so
    // they are worked out once.
    let mut interval_ms = sub.interval_ms;
    let mut max_data_points = sub.max_data_points;
    let (items, variables, identifiers, unfiltered, withheld, selection) = match (&sub.panel, &sub.queries) {
        (Some(panel), None) => {
            let asked = Asked {
                dashboard_id: &panel.dashboard_id,
                panel_id: &panel.panel_id,
                filters: sub.filters.clone(),
                counted: again,
            };
            let now = range.at(state.clock.now_ms());
            let (run, selection) = panel_run(state, ctx, &asked, &sub.variables, sub.limit, now).await?;
            let PanelRun { items, variables, identifiers, unfiltered, limits } = run;
            (interval_ms, max_data_points) = limits.apply(range.at(state.clock.now_ms()), interval_ms, max_data_points);
            // Errors of sources this subscriber may neither read nor query come without their
            // text, as on the panel route (`query::for_reader`). Part of the spec, so only
            // subscribers with the same rights share a feed.
            let withheld = unreadable_refs(state, ctx, &items).await?;
            (items, variables, Some(identifiers), unfiltered, withheld, selection)
        }
        (None, Some(items)) => {
            check_items(items)?;
            check_variables(&sub.variables)?;
            if sub.limit.is_some() {
                return Err(invalid_error("free queries carry their own limit"));
            }
            if !sub.filters.is_empty() {
                return Err(invalid_error("free queries carry their own filters"));
            }
            if items.iter().any(|i| i.cursor.is_some()) {
                return Err(invalid_error("live results start at the first page; drop cursor"));
            }
            let access = DatasourceAccess::load(&state.db, ctx).await?;
            for item in items {
                access.check(Permission::DatasourcesQuery, &item.datasource_id)?;
            }
            (items.clone(), sub.variables.clone(), None, Default::default(), Default::default(), None)
        }
        _ => return Err(invalid_error("give either panel or queries")),
    };
    Ok(Spec {
        org_id: ctx.org_id.clone(),
        items,
        range,
        interval_ms,
        max_data_points,
        variables,
        identifiers,
        refresh_ms,
        panel: sub.panel.as_ref().map(|p| (p.dashboard_id.clone(), p.panel_id.clone())),
        unfiltered,
        withheld,
        selection,
    })
}
