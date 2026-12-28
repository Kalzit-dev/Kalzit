//! The error of a tool call as the model gets it and the chat stores it. A source's own words may
//! quote its data in any form, so they are not searched for values: where a source has fields
//! excluded from AI, none of them go on, only Kalzit's code for the failure and facts Kalzit made
//! itself. The person finds the full error where they may see it: on the panel and in Explore.
//!
//! `ToolError` is the only error a tool's record can hold, and there are two ways to make one:
//! `from_source` with the rules of the sources involved, and `refusal` for what was refused before
//! any source was asked, which keeps only errors known to be Kalzit's own. So a new tool cannot
//! pass a source's text on by accident.

use serde::{Deserialize, Serialize};

use super::redact::DataPolicy;
use crate::datasources::api_error_body;
use crate::error::{ApiError, ERROR_CODES};
use crate::shapes::ErrorBody;

/// The reason of an error without its details, `cause` naming the failure.
const WITHHELD: &str = "ai.error_withheld";
/// The same where Kalzit knows the `line` too.
const WITHHELD_AT_LINE: &str = "ai.error_withheld_at_line";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ToolError(ErrorBody);

impl ToolError {
    /// The error of a query, a step, a schema or an options query, under the rules `policy` of
    /// the sources it read: unchanged without excluded fields.
    pub fn from_source(policy: &DataPolicy, error: ErrorBody) -> Self {
        let keeps = !policy.excludes_any() || own_words(&error);
        Self(if keeps { error } else { withheld(&error) })
    }

    /// A refusal before any source was asked. An error that may hold a source's words loses them
    /// here too, since no rules say that they may go on.
    pub fn refusal(e: ApiError) -> Self {
        Self::known(api_error_body(e))
    }

    fn known(error: ErrorBody) -> Self {
        Self(if own_words(&error) { error } else { withheld(&error) })
    }

    /// A stored error under the rules as they are now; `None` for rules that cannot be told, as
    /// the record names no source.
    pub fn restricted(&self, policy: Option<&DataPolicy>) -> Self {
        match policy {
            Some(policy) => Self::from_source(policy, self.0.clone()),
            None => Self::known(self.0.clone()),
        }
    }

    /// Leaves only the code: the record it belongs to is withheld.
    pub fn clear(&mut self) {
        self.0.message.clear();
        if self.0.params.take().is_some() {
            self.0.reason = None;
        }
    }

    pub fn message(&self) -> &str {
        &self.0.message
    }

    pub fn reason(&self) -> Option<&str> {
        self.0.reason.as_deref()
    }

    /// What failed, where the reason itself only says that the details are withheld.
    pub fn cause(&self) -> Option<&str> {
        self.reason().filter(|r| matches!(*r, WITHHELD | WITHHELD_AT_LINE))?;
        self.0.params.as_ref()?.get("cause").map(String::as_str)
    }
}

/// Whether `error` is Kalzit's own and names nothing but ids, names and limits. Everything not
/// listed counts as a source's words, and so does an error that carries another's text (`detail`)
/// or a value.
fn own_words(error: &ErrorBody) -> bool {
    if error.params.iter().flatten().any(|(key, _)| matches!(key.as_str(), "detail" | "value")) {
        return false;
    }
    match error.reason.as_deref() {
        // Made here before.
        Some(WITHHELD | WITHHELD_AT_LINE) => true,
        Some(reason) => {
            !matches!(error.code.as_str(), "datasource_error" | "query_rejected")
                && ["ai.", "query.", "variables.", "pattern."].iter().any(|own| reason.starts_with(own))
        }
        // `withheld` of the routes: a reader without rights on the source.
        None if error.message == crate::routes::query::WITHHELD_MESSAGE => true,
        None => matches!(error.code.as_str(), "not_found" | "forbidden" | "internal" | "busy"),
    }
}

/// `error` without a word of its message and parameters, except for facts Kalzit made itself: the
/// code, the reason (a literal), a line number it counted and the name of a dashboard variable.
fn withheld(error: &ErrorBody) -> ErrorBody {
    let code = ERROR_CODES.iter().find(|c| **c == error.code).copied().unwrap_or("datasource_error");
    let param = |key: &str| error.params.as_ref().and_then(|p| p.get(key));
    let mut cause = error.reason.as_deref().filter(|r| is_reason(r)).unwrap_or(code).to_string();
    let variable = param("name").filter(|n| cause.starts_with("variables.") && is_name(n));
    let line = param("line").and_then(|l| l.parse::<u32>().ok());
    if let Some(name) = variable {
        cause = format!("{cause}, {name}");
    }
    let what = match code {
        "query_rejected" => "Kalzit refused the query",
        "query_timeout" => "the query took too long",
        "datasource_target_blocked" => "the address of the data source is not allowed",
        "validation" => "the query or a step does not fit the data",
        _ => "the data source reported an error",
    };
    let at = line.map(|l| format!(", line {l}")).unwrap_or_default();
    let mut out = ApiError::validation(format!(
        "{what} ({cause}{at}); the details are withheld because fields of the data source are excluded from AI"
    ))
    .because(if line.is_some() { WITHHELD_AT_LINE } else { WITHHELD })
    .param("cause", &cause);
    if let Some(line) = line {
        out = out.param("line", line);
    }
    if let Some(name) = variable {
        out = out.param("name", name);
    }
    ErrorBody {
        code: code.to_string(),
        request_id: error.request_id.clone(),
        retry_after_secs: error.retry_after_secs,
        ..api_error_body(out)
    }
}

/// Whether `text` has the form of a reason code (`postgres.query_failed`).
fn is_reason(text: &str) -> bool {
    text.len() <= 80
        && text.contains('.')
        && text.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_'))
}

fn is_name(text: &str) -> bool {
    text.len() <= 64 && text.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

#[cfg(test)]
mod tests {
    use super::super::store::DatasourceAccess;
    use super::*;

    fn policy(excluded: &[&str]) -> DataPolicy {
        let access =
            DatasourceAccess { readable: true, excluded_fields: excluded.iter().map(|s| s.to_string()).collect() };
        DataPolicy::new(&access, 10)
    }

    /// Database errors that quote a value, each in another way.
    const TEXTS: [&str; 5] = [
        "duplicate key value violates \"kunden_email_key\": Key (email)=(ana@geheim.example) already exists.",
        "ungültige Eingabesyntax für Typ integer: »ana@geheim.example«",
        "can't cast ana@geheim.example to a number, near 'x'",
        "invalid input syntax for type integer: \"ana@geheim.example\"",
        "Duplicate entry ana@geheim.example",
    ];

    fn source_error(text: &str) -> ErrorBody {
        api_error_body(
            ApiError::new(axum::http::StatusCode::BAD_GATEWAY, "datasource_error", text)
                .because("postgres.query_failed")
                .param("detail", text)
                .param("line", "ana@geheim.example"),
        )
    }

    fn shown(e: &ToolError) -> String {
        serde_json::to_string(e).unwrap()
    }

    #[test]
    fn no_word_of_a_source_goes_on_when_it_has_excluded_fields() {
        for text in TEXTS {
            let error = source_error(text);
            let plain = ToolError::from_source(&policy(&[]), error.clone());
            assert_eq!(plain.0, error, "unchanged without excluded fields");
            let mut wrapped = source_error(text);
            wrapped.reason = Some("variables.options_failed".into());
            wrapped.params.as_mut().unwrap().insert("name".into(), "kunde".into());
            let mut bare = source_error(text);
            (bare.reason, bare.params) = (None, None);
            let mut step = source_error(text);
            (step.code, step.reason) = ("validation".into(), Some("analysis.failed".into()));
            for error in [error, wrapped, bare, step] {
                let excluded = policy(&["kunden.iban"]);
                let stored = ToolError::from_source(&policy(&[]), error.clone());
                for hidden in [
                    ToolError::from_source(&excluded, error.clone()),
                    stored.restricted(Some(&excluded)),
                    stored.restricted(None),
                ] {
                    assert_eq!(hidden.reason(), Some(WITHHELD), "{hidden:?}");
                    let json = shown(&hidden);
                    for word in ["geheim", "ana@", "email", "Key", "cast", "Eingabe", "Duplicate", "duplicate"] {
                        assert!(!json.contains(word), "{word} in {json}");
                    }
                    assert_eq!(hidden.restricted(Some(&excluded)), hidden, "reading it again changes nothing");
                }
            }
        }
    }

    #[test]
    fn a_refusal_without_known_rules_keeps_only_kalzits_own_words() {
        for text in TEXTS {
            let e = ApiError::new(axum::http::StatusCode::BAD_GATEWAY, "datasource_error", text);
            assert!(!shown(&ToolError::refusal(e)).contains("geheim"));
            let e = ApiError::validation(text).because("variables.all_options_failed").param("detail", text);
            assert!(!shown(&ToolError::refusal(e)).contains("geheim"));
        }
        let own = [
            ApiError::not_found(),
            ApiError::validation("the panel has no query to run").because("ai.query_empty"),
            ApiError::validation("variable kunde has no value").because("variables.no_options").param("name", "kunde"),
        ];
        for e in own {
            let body = api_error_body(e.clone());
            assert_eq!(ToolError::refusal(e.clone()).0, body);
            assert_eq!(ToolError::from_source(&policy(&["email"]), body.clone()).0, body);
        }
    }

    #[test]
    fn facts_kalzit_made_itself_stay() {
        let mut error = source_error("line 7 is not valid JSON: ana@geheim.example");
        error.reason = Some("file.ndjson_line_invalid".into());
        error.params = Some([("line".to_string(), "7".to_string())].into());
        let hidden = ToolError::from_source(&policy(&["email"]), error);
        assert_eq!(hidden.reason(), Some(WITHHELD_AT_LINE));
        assert_eq!(hidden.cause(), Some("file.ndjson_line_invalid"));
        assert!(hidden.message().contains("(file.ndjson_line_invalid, line 7)"), "{}", hidden.message());
        assert_eq!(hidden.0.code, "datasource_error");
        let mut error = source_error("x");
        error.reason = Some("variables.options_failed".into());
        error.params.as_mut().unwrap().insert("name".into(), "kunde".into());
        let hidden = ToolError::from_source(&policy(&["email"]), error);
        assert_eq!(hidden.cause(), Some("variables.options_failed, kunde"));
    }
}
