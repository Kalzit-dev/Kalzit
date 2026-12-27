//! Equal queries in flight run once (docs/ARCHITECTURE.md, "Query cache"): a query that equals
//! one still running waits for that run's answer instead of asking the source again.
//!
//! - **Equal means the same answer.** The key (`cache::flight_key`) is the query cache's own: the
//!   caller (organization, user, role, permissions, scope), the source with its version, the
//!   query with everything that shapes it and the exact time range, plus the generations of
//!   rights, target rules and source it started under and whose query slots it takes. So nobody
//!   ever gets what another person ran, a run from before a change of rights or of the source is
//!   not joined, and visitors of a public link join each other but never someone signed in.
//! - **Who joins.** What people look at (`CacheMode::Use`): panels, Explore, variable options and
//!   AI calls. "Refresh" asks the source itself, as do alert rules, reports, exports, live feeds
//!   and annotations (`CacheMode::Off`).
//! - **Leaving stops nobody else.** Every caller holds the run and drives it; it goes on while one
//!   of them is there and is dropped (cancelled in the source, its slots free) with the last.
//! - **Only whole answers are handed on**, and that the query took longer than its time limit.
//!   Any other error, an answer cut at the response size and one with a failed step may be the
//!   doing of the one request that met them (its memory, its wait for a slot, a fault): whoever
//!   joined then runs the query. Nothing outlives the run.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use futures_util::FutureExt;
use futures_util::future::{BoxFuture, Shared, WeakShared};

use super::cache::Key;
use crate::locks::MutexExt;
use crate::shapes::QueryOutcome;

/// Whether equal queries in flight run once.
pub const JOIN_EQUAL_QUERIES: bool = true;

/// How a run ended.
#[derive(Clone)]
pub struct Ran {
    outcome: Arc<QueryOutcome>,
    /// Whether it answers those who joined too (see the module notes).
    pub for_all: bool,
}

impl Ran {
    pub fn new(outcome: QueryOutcome, for_all: bool) -> Self {
        Self { outcome: Arc::new(outcome), for_all }
    }

    pub fn outcome(&self) -> &QueryOutcome {
        &self.outcome
    }

    /// The outcome, copied only while someone else still holds it.
    pub fn into_outcome(self) -> QueryOutcome {
        Arc::try_unwrap(self.outcome).unwrap_or_else(|shared| (*shared).clone())
    }
}

/// A run's end; none when it broke off by a fault of Kalzit (a panic).
type Run = BoxFuture<'static, Option<Ran>>;

/// The runs under way on this server, by key. Only their callers keep them alive.
#[derive(Default)]
pub struct Flights {
    open: Mutex<HashMap<Key, (u64, WeakShared<Run>)>>,
    ids: AtomicU64,
}

/// Takes a run out of `Flights` when it ends or is dropped, before anyone sees its answer: who
/// asks after that asks the source.
struct Ends {
    flights: Arc<Flights>,
    key: Key,
    id: u64,
}

impl Drop for Ends {
    fn drop(&mut self) {
        let mut open = self.flights.open.lock_or_recover();
        if open.get(&self.key).is_some_and(|(id, _)| *id == self.id) {
            open.remove(&self.key);
        }
    }
}

impl Flights {
    /// The run of `key` under way (`true`), or a new one made of `start`.
    pub fn join_or_start(self: &Arc<Self>, key: Key, start: impl FnOnce() -> Run) -> (Shared<Run>, bool) {
        let mut open = self.open.lock_or_recover();
        if let Some(run) = open.get(&key).and_then(|(_, run)| run.upgrade()) {
            return (run, true);
        }
        let id = self.ids.fetch_add(1, Ordering::Relaxed);
        let ends = Ends { flights: self.clone(), key, id };
        let work = start();
        let run = async move {
            let _ends = ends;
            work.await
        }
        .boxed()
        .shared();
        if let Some(weak) = run.downgrade() {
            open.insert(key, (id, weak));
        }
        (run, false)
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.open.lock_or_recover().len()
    }
}
