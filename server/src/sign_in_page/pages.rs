//! The own text pages (imprint, privacy, ...): public, one title and text per language, at most
//! `MAX_PAGES`. The text is written with a few Markdown marks and never becomes HTML; the UI builds
//! it from elements, like the notice of the sign-in page.

use serde::{Deserialize, Serialize};

use super::Localized;
use crate::error::{ApiError, ApiResult};

pub const MAX_PAGES: i64 = 5;
const MAX_TITLE_CHARS: usize = 80;
const MAX_TEXT_CHARS: usize = 50_000;

/// A page as it is stored.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TextPage {
    pub title: Localized,
    pub text: Localized,
}

impl TextPage {
    pub fn check(&self) -> Result<(), (&'static str, String)> {
        self.title.check("title", MAX_TITLE_CHARS, false).map_err(|e| ("title", e))?;
        self.text.check("text", MAX_TEXT_CHARS, true).map_err(|e| ("text", e))?;
        if self.title.is_empty() {
            return Err(("title", "a page needs a title".into()));
        }
        Ok(())
    }
}

#[derive(sqlx::FromRow)]
pub struct Row {
    pub slug: String,
    pub doc: String,
    pub version: i64,
    pub updated_at: i64,
}

impl Row {
    pub fn page(&self) -> ApiResult<TextPage> {
        serde_json::from_str(&self.doc)
            .map_err(|e| ApiError::internal("sign-in page", format!("the page {} cannot be read: {e}", self.slug)))
    }
}

pub async fn all<'c, E>(db: E) -> ApiResult<Vec<Row>>
where
    E: sqlx::Executor<'c, Database = sqlx::Any>,
{
    Ok(sqlx::query_as("SELECT slug, doc, version, updated_at FROM sign_in_pages ORDER BY slug").fetch_all(db).await?)
}

pub async fn by_slug<'c, E>(db: E, slug: &str) -> ApiResult<Option<Row>>
where
    E: sqlx::Executor<'c, Database = sqlx::Any>,
{
    Ok(sqlx::query_as("SELECT slug, doc, version, updated_at FROM sign_in_pages WHERE slug = $1")
        .bind(slug)
        .fetch_optional(db)
        .await?)
}

pub async fn slugs<'c, E>(db: E) -> ApiResult<Vec<String>>
where
    E: sqlx::Executor<'c, Database = sqlx::Any>,
{
    let rows: Vec<(String,)> = sqlx::query_as("SELECT slug FROM sign_in_pages").fetch_all(db).await?;
    Ok(rows.into_iter().map(|(slug,)| slug).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_needs_a_title_and_has_limits() {
        let title = Localized { de: "Impressum".into(), en: String::new() };
        let page = |text: String| TextPage { title: title.clone(), text: Localized { de: text, en: String::new() } };
        assert!(page("# Angaben\n\nStadtwerke".into()).check().is_ok());
        assert!(page("ä".repeat(MAX_TEXT_CHARS)).check().is_ok());
        assert_eq!(page("ä".repeat(MAX_TEXT_CHARS + 1)).check().unwrap_err().0, "text");
        assert_eq!(TextPage::default().check().unwrap_err().0, "title");
    }
}
