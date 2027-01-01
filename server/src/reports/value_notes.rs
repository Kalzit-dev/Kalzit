//! What a report says when a panel's values are not the source's raw, exact ones (hourly averages,
//! estimated counts): the notices of `shapes::VALUE_NOTICES`, under the panel in the PDF and in the
//! mail with the CSV files. The texts are those of the UI's catalogs and name no source.

use super::gather::{Content, Gathered, PanelOut};
use super::model::ReportLanguage;
use crate::shapes::{QueryResult, VALUE_NOTICES};

/// The value notices of a query's answer that `notes` does not hold yet.
pub fn collect(result: &QueryResult, notes: &mut Vec<&'static str>) {
    let QueryResult::Frame { frame } = result else { return };
    for notice in frame.meta().iter().flat_map(|m| &m.notices) {
        if let Some(code) = VALUE_NOTICES.iter().find(|c| **c == notice.code)
            && !notes.contains(code)
        {
            notes.push(code);
        }
    }
}

/// The text of a value notice.
pub fn text(code: &str, language: ReportLanguage) -> Option<&'static str> {
    let (de, en) = match code {
        "values.hourly_avg" => (
            "Mittelwerte je Stunde, keine Rohwerte. Gezeigt werden nur volle Stunden des Zeitraums.",
            "Hourly averages, not raw values. Only full hours of the time range are shown.",
        ),
        "values.hourly_min" => (
            "Minimum je Stunde, keine Rohwerte. Gezeigt werden nur volle Stunden des Zeitraums.",
            "Hourly minimums, not raw values. Only full hours of the time range are shown.",
        ),
        "values.hourly_max" => (
            "Maximum je Stunde, keine Rohwerte. Gezeigt werden nur volle Stunden des Zeitraums.",
            "Hourly maximums, not raw values. Only full hours of the time range are shown.",
        ),
        "values.approximate" => (
            "Ungefähre Anzahl. Die neuesten Änderungen können fehlen.",
            "Approximate counts. The newest changes may be missing.",
        ),
        _ => return None,
    };
    Some(if language == ReportLanguage::De { de } else { en })
}

/// The lines of the mail about the CSV files, whose columns stay as they are: per kind of value,
/// the panels whose tables hold it. `one_file`: the report has one CSV file, not several.
pub fn csv_lines(g: &Gathered, language: ReportLanguage, one_file: bool) -> Vec<String> {
    let mut lines = Vec::new();
    for code in VALUE_NOTICES {
        let has = |p: &&PanelOut| match &p.content {
            Content::Results(r) => !r.frames.is_empty() && r.value_notes.contains(code),
            _ => false,
        };
        let panels: Vec<&str> = g
            .panels
            .iter()
            .filter(has)
            .map(|p| if p.title.trim().is_empty() { p.id.as_str() } else { p.title.as_str() })
            .collect();
        let Some(text) = text(code, language).filter(|_| !panels.is_empty()) else { continue };
        let panels = panels.join(", ");
        lines.push(match (language, one_file) {
            (ReportLanguage::De, false) => format!("Zu den Werten in den CSV-Dateien ({panels}): {text}"),
            (ReportLanguage::De, true) => format!("Zu den Werten in der CSV-Datei ({panels}): {text}"),
            (ReportLanguage::En, false) => format!("About the values in the CSV files ({panels}): {text}"),
            (ReportLanguage::En, true) => format!("About the values in the CSV file ({panels}): {text}"),
        });
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_value_notice_reads_as_in_the_ui() {
        let de = include_str!("../../../ui/src/i18n/de/start/datasources.json");
        let en = include_str!("../../../ui/src/i18n/en/start/datasources.json");
        for (language, catalog) in [(ReportLanguage::De, de), (ReportLanguage::En, en)] {
            let catalog: serde_json::Value = serde_json::from_str(catalog).unwrap();
            for code in VALUE_NOTICES {
                let ui = catalog[format!("datasources.reason.{code}")].as_str();
                assert!(ui.is_some(), "{code} has no text in the catalog");
                assert_eq!(text(code, language), ui, "{code}");
            }
        }
        assert_eq!(text("jira.counted", ReportLanguage::De), None);
    }
}
