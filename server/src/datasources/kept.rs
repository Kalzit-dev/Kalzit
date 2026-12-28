//! What a connection learned about its source and hands on when it is built anew.
//!
//! `DataSources` builds every connection again after ten minutes, so names are resolved again, and
//! certificates and secrets are read and checked again. That stays: a connection that is used all
//! the time would otherwise never notice a changed address or certificate. But lists that the
//! source itself told, and that take it seconds, need not be asked for again only because of that
//! (PERF-C2). They go along as long as the source's version, the target rules and the network
//! profile are the same (`Cached::fits`) and so are its secrets (`Kept::with`); after any change
//! nothing is handed on. Never put a secret, a token or a client here.

use std::any::Any;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use zeroize::Zeroizing;

use crate::locks::MutexExt as _;
use crate::secrets::Keyring;

/// The place in a connection; each kind keeps one type in it (`Connection::kept`).
#[derive(Clone, Default)]
pub(super) struct Kept {
    told: Arc<OnceLock<Arc<dyn Any + Send + Sync>>>,
    /// The mark of the secrets it was told with (`secrets_mark`).
    secrets: Option<[u8; 32]>,
}

impl Kept {
    /// This place for a connection with the secrets of `mark`: a new one unless they are the same.
    /// A changed secret raises the source's version, so this only matters where one did not.
    pub fn with(self, mark: [u8; 32]) -> Self {
        let told = if self.secrets == Some(mark) { self.told } else { Arc::default() };
        Self { told, secrets: Some(mark) }
    }

    pub fn told<T: Default + Any + Send + Sync>(&self) -> Arc<T> {
        let told = self.told.get_or_init(|| Arc::new(T::default())).clone();
        told.downcast().unwrap_or_default()
    }
}

/// Tells two sets of secrets apart without holding them. It covers the values, not their stored
/// form, and is signed with Kalzit's key, so nobody can try values against it.
pub(super) fn secrets_mark(keyring: &Keyring, secrets: &BTreeMap<String, Zeroizing<String>>) -> [u8; 32] {
    let mut text = Zeroizing::new(String::from("kalzit-source-secrets"));
    for part in secrets.iter().flat_map(|(field, value)| [field.as_str(), value.as_str()]) {
        text.push_str(&format!("\0{}\0", part.len()));
        text.push_str(part);
    }
    keyring.sign(text.as_bytes())
}

/// How long a value is good, and how much longer it still serves while a new one is read.
#[derive(Clone, Copy)]
pub struct Keep {
    pub fresh: Duration,
    pub old: Duration,
}

/// A value read from a source. One reads it at a time; nobody holds `value` meanwhile.
pub struct Known<T> {
    /// The value, until when it is fresh and until when it serves at all.
    value: Mutex<Option<(T, Instant, Instant)>>,
    pub reading: Arc<tokio::sync::Mutex<()>>,
}

pub enum Age<T> {
    Fresh(T),
    /// Still serves, but a new one should be read.
    Old(T),
    Gone,
}

impl<T> Default for Known<T> {
    fn default() -> Self {
        Self { value: Mutex::new(None), reading: Arc::default() }
    }
}

impl<T: Clone> Known<T> {
    pub fn now(&self) -> Age<T> {
        let now = Instant::now();
        match self.value.lock_or_recover().as_ref() {
            Some((value, fresh, _)) if now < *fresh => Age::Fresh(value.clone()),
            Some((value, _, serves)) if now < *serves => Age::Old(value.clone()),
            _ => Age::Gone,
        }
    }

    /// Keeps `value`; `None` forgets the one there is.
    pub fn set(&self, value: Option<T>, keep: Keep) {
        let fresh = Instant::now() + keep.fresh;
        *self.value.lock_or_recover() = value.map(|v| (v, fresh, fresh + keep.old));
    }

    /// The fresh value, or a new one. Callers at the same time wait for one read and take its
    /// answer; a failure is not kept.
    pub async fn get<E, Fut>(&self, keep: Keep, read: impl FnOnce() -> Fut) -> Result<T, E>
    where
        Fut: Future<Output = Result<T, E>>,
    {
        if let Age::Fresh(value) = self.now() {
            return Ok(value);
        }
        let _turn = self.reading.lock().await;
        if let Age::Fresh(value) = self.now() {
            return Ok(value);
        }
        let value = read().await?;
        self.set(Some(value.clone()), keep);
        Ok(value)
    }

    /// As if `by` had passed since the value was read.
    #[cfg(test)]
    pub fn age(&self, by: Duration) {
        if let Some((_, fresh, serves)) = self.value.lock_or_recover().as_mut() {
            for until in [fresh, serves] {
                // A computer that runs for less than `by` has no such instant; now is over as well.
                *until = until.checked_sub(by).unwrap_or_else(Instant::now);
            }
        }
    }
}
