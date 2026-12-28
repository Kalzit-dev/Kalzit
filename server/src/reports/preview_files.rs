//! The PDF of a preview under an address of its own, for the frame that shows it.
//!
//! WebKit applies a page's `frame-ancestors 'none'` to a file the page made itself, so Safari
//! leaves a frame with such a PDF empty. The frame therefore loads the file from the server. The
//! file stays in this process's memory only, for `KEEP`, and only for the person it was drawn
//! for: every read checks the draft again with their rights of now (`routes::reports`). With
//! several servers another one does not know the address; the UI asks first and shows its own
//! copy then.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Bytes;

use super::model::ReportInput;
use crate::locks::MutexExt;

/// How long an address leads to its file.
pub const KEEP: Duration = Duration::from_secs(5 * 60);
/// Files kept for one person in one organization; a new one replaces the oldest.
pub const MAX_PER_PERSON: usize = 3;
/// The largest file kept, and all files together; beyond that the oldest goes.
pub const MAX_FILE_BYTES: usize = 32 << 20;
pub const MAX_BYTES: usize = 128 << 20;

pub struct PreviewFile {
    pub org_id: String,
    pub user_id: String,
    /// What it was drawn from: what it needs to be read is checked with it again. Its recipients
    /// and description are not kept.
    pub input: ReportInput,
    pub name: String,
    pub data: Bytes,
}

struct Kept {
    id: String,
    until_ms: i64,
    file: Arc<PreviewFile>,
}

/// The files kept, the oldest first.
#[derive(Default)]
pub struct PreviewFiles {
    kept: Mutex<Vec<Kept>>,
}

impl PreviewFiles {
    /// Keeps `file` and answers its id, or `None` when it is too large to keep.
    pub fn keep(self: &Arc<Self>, mut file: PreviewFile, now_ms: i64) -> Option<String> {
        let size = file.data.len();
        if size > MAX_FILE_BYTES {
            return None;
        }
        // The checks do not look at them, and `MAX_BYTES` does not count them.
        file.input.recipients = Vec::new();
        file.input.description = None;
        let id = crate::routes::new_id();
        {
            let mut kept = self.kept.lock_or_recover();
            kept.retain(|k| k.until_ms > now_ms);
            let own = |k: &Kept| k.file.org_id == file.org_id && k.file.user_id == file.user_id;
            if kept.iter().filter(|k| own(k)).count() >= MAX_PER_PERSON
                && let Some(oldest) = kept.iter().position(own)
            {
                kept.remove(oldest);
            }
            let mut total: usize = kept.iter().map(|k| k.file.data.len()).sum();
            while total + size > MAX_BYTES && !kept.is_empty() {
                total -= kept.remove(0).file.data.len();
            }
            let until_ms = now_ms + KEEP.as_millis() as i64;
            kept.push(Kept { id: id.clone(), until_ms, file: Arc::new(file) });
        }
        // Its memory is given back also when nobody asks again.
        let (files, late) = (Arc::downgrade(self), id.clone());
        tokio::spawn(async move {
            tokio::time::sleep(KEEP).await;
            if let Some(files) = files.upgrade() {
                files.drop_file(&late);
            }
        });
        Some(id)
    }

    /// The file `id` leads to for this person, while it is kept.
    pub fn find(&self, id: &str, org_id: &str, user_id: &str, now_ms: i64) -> Option<Arc<PreviewFile>> {
        let kept = self.kept.lock_or_recover();
        kept.iter()
            .find(|k| k.id == id && k.until_ms > now_ms && k.file.org_id == org_id && k.file.user_id == user_id)
            .map(|k| k.file.clone())
    }

    pub fn drop_file(&self, id: &str) {
        self.kept.lock_or_recover().retain(|k| k.id != id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(user: &str, bytes: usize) -> PreviewFile {
        let input = serde_json::json!({
            "name": "Woche", "dashboardId": "d1", "schedule": { "kind": "daily", "time": "10:00" },
            "timeZone": "Europe/Berlin", "formats": ["pdf"], "language": "de",
            "description": "Für alle", "recipients": [{ "email": "kim@example.com" }]
        });
        PreviewFile {
            org_id: "o1".into(),
            user_id: user.into(),
            input: serde_json::from_value(input).unwrap(),
            name: "Woche.pdf".into(),
            data: vec![0u8; bytes].into(),
        }
    }

    #[tokio::test]
    async fn a_file_is_there_for_its_person_and_for_a_while() {
        let files = Arc::new(PreviewFiles::default());
        let id = files.keep(file("u1", 10), 1000).unwrap();
        let end = 1000 + KEEP.as_millis() as i64;
        let kept = files.find(&id, "o1", "u1", end - 1).expect("still there");
        assert!(kept.input.recipients.is_empty() && kept.input.description.is_none(), "not needed to check it");
        assert!(files.find(&id, "o1", "u1", end).is_none(), "its time is over");
        assert!(files.find(&id, "o1", "u2", 1000).is_none(), "another person");
        assert!(files.find(&id, "o2", "u1", 1000).is_none(), "another organization");
        assert!(files.find("else", "o1", "u1", 1000).is_none());
    }

    #[tokio::test]
    async fn the_oldest_files_make_room() {
        let files = Arc::new(PreviewFiles::default());
        let other = files.keep(file("u2", 10), 0).unwrap();
        let ids: Vec<String> = (0..=MAX_PER_PERSON).map(|_| files.keep(file("u1", 10), 0).unwrap()).collect();
        assert!(files.find(&ids[0], "o1", "u1", 0).is_none());
        assert!(ids[1..].iter().all(|id| files.find(id, "o1", "u1", 0).is_some()));
        assert!(files.find(&other, "o1", "u2", 0).is_some());
        // All files together stay within the limit; one too large is not kept at all.
        assert!(files.keep(file("u1", MAX_FILE_BYTES + 1), 0).is_none());
        let large: Vec<String> =
            (0..5).map(|n| files.keep(file(&format!("v{n}"), MAX_FILE_BYTES), 0).unwrap()).collect();
        assert!(files.find(&other, "o1", "u2", 0).is_none());
        assert!(files.find(&large[0], "o1", "v0", 0).is_none());
        assert!(files.find(&large[4], "o1", "v4", 0).is_some());
        let total: usize = files.kept.lock_or_recover().iter().map(|k| k.file.data.len()).sum();
        assert!(total <= MAX_BYTES, "{total}");
    }
}
