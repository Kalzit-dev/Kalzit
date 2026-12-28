//! The reasons a report's panel is missing that a person can act on, in the report's language: for
//! the PDF of a preview and the mail to the creator. Other reasons read as their English text; in
//! the browser every reason goes through the catalogs (`ui/src/features/reports/reasons.ts`).

use std::collections::BTreeMap;

use super::model::ReportLanguage;

/// The text of `code` in `language`, where there is one. `params` as the reason carries them
/// (docs/api/reports.md, "Reasons").
pub fn text(code: &str, params: &BTreeMap<String, String>, language: ReportLanguage) -> Option<String> {
    let name = params.get("name")?;
    let id = params.get("id").map_or("", String::as_str);
    let de = language == ReportLanguage::De;
    Some(match code {
        "variables.no_options" if de => {
            format!("Die Variable {name} hat keinen Wert: Die Abfrage für ihre Auswahl findet nichts.")
        }
        "variables.no_options" => format!("The variable {name} has no value: its query finds nothing to choose from."),
        "variables.options_failed" | "variables.all_options_failed" if de => {
            format!(
                "Die Werte der Variable {name} ließen sich nicht lesen. Die Ursache steht im Server-Log unter {id}."
            )
        }
        "variables.options_failed" | "variables.all_options_failed" => {
            format!("The values of the variable {name} could not be read. The server log names the cause under {id}.")
        }
        "variables.options_forbidden" if de => {
            format!(
                "Die Variable {name} hat keinen Wert: Der Ersteller des Berichts darf ihre Datenquelle nicht abfragen."
            )
        }
        "variables.options_forbidden" => {
            format!("The variable {name} has no value: the report's creator may not query its data source.")
        }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn variables_without_a_value_are_named_in_the_reports_language() {
        let params: BTreeMap<String, String> =
            [("name", "region"), ("id", "abc")].map(|(k, v)| (k.to_string(), v.to_string())).into();
        for code in ["no_options", "options_failed", "all_options_failed", "options_forbidden"] {
            let code = format!("variables.{code}");
            let de = text(&code, &params, ReportLanguage::De).unwrap();
            let en = text(&code, &params, ReportLanguage::En).unwrap();
            assert!(de.contains("Variable region") && en.contains("variable region") && de != en, "{de} {en}");
            assert_eq!(de.contains("abc"), code.ends_with("failed"), "{de}");
        }
        assert_eq!(text("steps.timeout", &params, ReportLanguage::De), None);
        // A run stored before the reason carried its names keeps its English text.
        assert_eq!(text("variables.all_options_failed", &BTreeMap::new(), ReportLanguage::De), None);
    }
}
