//! Equal queries in flight run once (docs/ARCHITECTURE.md, "Query cache"): a query that equals
//! one still running waits for that run's answer instead of asking the source again.
//!
//! - **Equal means the same answer.** The key (`cache::flight_key`) is the query cache's own: the
//!   caller (organization, user, role, permissions, scope), the source with its version, the
//!   query with everything that shapes it and the exact time range, plus the generations of
//!   rights, target rules and source it started under, whose query slots it takes and its limits.
//!   So nobody ever gets what another person ran, a run from before a change of rights or of the
//!   source is not joined, and visitors of a public link join each other but never someone signed
//!   in.
//! - **Who joins.** What people look at (`CacheMode::Use`): panels, Explore, variable options and
//!   AI calls. "Refresh" asks the source itself, as do alert rules, reports, exports, live feeds
//!   and annotations (`CacheMode::Off`).
//! - **Leaving stops nobody else.** Every caller holds the run and drives it; it goes on while one
//!   of them is there and is dropped (cancelled in the source, its slots free) with the last. The
//!   run itself waits for a slot without a limit: each caller gives up after their own wait
//!   (`Place`), and the others keep the place in the queue.
//! - **What is handed on** is what everyone would have got: the outcome of a run that had its
//!   request to itself, and otherwise whole answers and the source's errors. What a run was refused
//!   because its request or the server had no memory left (`ResponseBudget::was_short`) stays with
//!   that request, as does a fault of Kalzit: then one of those who joined runs the query next, in
//!   the slot of the run before (`Ran::hand_on`), and the others join that. A run that broke off by
//!   a panic hands on nothing.
//! - Nothing outlives the run.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use futures_util::FutureExt;
use futures_util::future::{BoxFuture, Shared, WeakShared};

use super::cache::Key;
use super::{QuerySlots, TakenSlots};
use crate::locks::MutexExt;
use crate::shapes::QueryOutcome;

/// Whether equal queries in flight run once.
pub const JOIN_EQUAL_QUERIES: bool = true;

/// Where a run is in the queue for a query slot, for the callers who wait for it.
#[derive(Debug, Default)]
pub struct Place(AtomicU8);

impl Place {
    const OWN: u8 = 0;
    const SHARED: u8 = 1;
    const SERVER: u8 = 2;
    const RUNNING: u8 = 3;

    /// It now waits for a slot of `taken`.
    pub fn waits_for(&self, taken: TakenSlots) {
        let at = match taken {
            TakenSlots::Own => Self::OWN,
            TakenSlots::Shared => Self::SHARED,
            TakenSlots::Server => Self::SERVER,
        };
        self.0.store(at, Ordering::SeqCst);
    }

    /// It has its slots.
    pub fn runs(&self) {
        self.0.store(Self::RUNNING, Ordering::SeqCst);
    }

    /// The slots it waits for; none once it runs.
    pub fn waiting(&self) -> Option<TakenSlots> {
        match self.0.load(Ordering::SeqCst) {
            Self::OWN => Some(TakenSlots::Own),
            Self::SHARED => Some(TakenSlots::Shared),
            Self::SERVER => Some(TakenSlots::Server),
            _ => None,
        }
    }
}

/// How a run ended.
#[derive(Clone)]
pub struct Ran {
    outcome: Arc<QueryOutcome>,
    /// Whether it answers those who joined too (see the module notes).
    pub for_all: bool,
    /// The slots of a run that is not for all, for whoever runs the query next.
    slots: Arc<Mutex<Option<QuerySlots>>>,
}

impl Ran {
    pub fn new(outcome: QueryOutcome, for_all: bool, slots: Option<QuerySlots>) -> Self {
        let slots = if for_all { None } else { slots };
        Self { outcome: Arc::new(outcome), for_all, slots: Arc::new(Mutex::new(slots)) }
    }

    pub fn outcome(&self) -> &QueryOutcome {
        &self.outcome
    }

    /// The outcome, copied only while someone else still holds it.
    pub fn into_outcome(self) -> QueryOutcome {
        Arc::try_unwrap(self.outcome).unwrap_or_else(|shared| (*shared).clone())
    }

    /// The run's slots, for the first who asks: whoever waited for it does not queue again.
    pub fn hand_on(&self) -> Option<QuerySlots> {
        self.slots.lock_or_recover().take()
    }
}

/// A run's end; none when it broke off by a fault of Kalzit (a panic).
pub type Run = BoxFuture<'static, Option<Ran>>;

/// `work` as a run: a panic in it ends the run without an outcome instead of breaking everyone
/// who joined.
pub fn guarded(work: impl Future<Output = Ran> + Send + 'static) -> Run {
    std::panic::AssertUnwindSafe(work).catch_unwind().map(Result::ok).boxed()
}

struct Open {
    id: u64,
    run: WeakShared<Run>,
    place: Arc<Place>,
}

/// The runs under way on this server, by key. Only their callers keep them alive.
#[derive(Default)]
pub struct Flights {
    open: Mutex<HashMap<Key, Open>>,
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
        if open.get(&self.key).is_some_and(|run| run.id == self.id) {
            open.remove(&self.key);
        }
    }
}

impl Flights {
    /// The run of `key` under way (`true`), or a new one made of `start`, with its place in the
    /// queue.
    pub fn join_or_start(
        self: &Arc<Self>,
        key: Key,
        start: impl FnOnce(Arc<Place>) -> Run,
    ) -> (Shared<Run>, Arc<Place>, bool) {
        let mut open = self.open.lock_or_recover();
        if let Some(found) = open.get(&key)
            && let Some(run) = found.run.upgrade()
        {
            return (run, found.place.clone(), true);
        }
        let id = self.ids.fetch_add(1, Ordering::Relaxed);
        let ends = Ends { flights: self.clone(), key, id };
        let place = Arc::new(Place::default());
        let work = start(place.clone());
        let run = async move {
            let _ends = ends;
            work.await
        }
        .boxed()
        .shared();
        if let Some(weak) = run.downgrade() {
            open.insert(key, Open { id, run: weak, place: place.clone() });
        }
        (run, place, false)
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.open.lock_or_recover().len()
    }
}
