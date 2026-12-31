//! What a report's files hold, panel by panel (Redesign089 D5): for each panel whether the PDF
//! draws it, which CSV files hold its tables, and why it is missing from a file or failed. Worked
//! out from the same decisions the renderers take (`pdf::placeholder`, `csv::plan`), never from
//! the values of the results, so a preview and every run say exactly what went out.

use super::csv;
use super::gather::{Content, Gathered};
use super::model::{PanelOutcome, PanelResult, ReportOutcome, RunError};
use super::pdf;

/// The failure codes of panels that do not fail a run: the PDF shows a placeholder instead.
pub fn placeholder_only(code: &str) -> bool {
    matches!(code, "reports.panel_removed" | "reports.panel_no_queries")
}

fn reason(code: &str, message: impl Into<String>) -> RunError {
    RunError { code: code.to_string(), message: message.into(), params: None }
}

/// The files a report made, or would have made: whether it has a PDF and CSV files, and the name
/// of the one CSV file that holds every query (`Report.csvOneFile`).
#[derive(Clone, Copy, Debug)]
pub struct Formats<'a> {
    pub pdf: bool,
    pub csv: bool,
    pub csv_one: Option<&'a str>,
}

/// The panels of `g` in the report's order, for a report with `formats`.
pub fn panels(g: &Gathered, formats: Formats<'_>) -> Vec<PanelOutcome> {
    let (planned, left_out) = if formats.csv { csv::plan(g, formats.csv_one) } else { (Vec::new(), Vec::new()) };
    g.panels
        .iter()
        .enumerate()
        .map(|(index, panel)| {
            let title = panel.title.clone();
            if let Content::Unavailable { code, message, params } = &panel.content
                && !placeholder_only(code)
            {
                return PanelOutcome {
                    panel_id: panel.id.clone(),
                    title,
                    result: PanelResult::Failed,
                    pdf: false,
                    csv: Vec::new(),
                    reason: Some(RunError {
                        params: (!params.is_empty()).then(|| params.clone()),
                        ..reason(code, message.clone())
                    }),
                };
            }
            let drawn_as = if formats.pdf { pdf::placeholder(panel) } else { None };
            let in_pdf = formats.pdf && drawn_as.is_none();
            let mut names: Vec<String> = planned.iter().filter(|p| p.panel == index).map(|p| p.name.clone()).collect();
            names.dedup();
            let csv_reason = if formats.csv && names.is_empty() {
                match (&panel.content, left_out.iter().find(|l| l.panel_id == panel.id)) {
                    (_, Some(l)) => {
                        Some(reason(l.code, "documents, a graph or a trace need a step to a table for a CSV file"))
                    }
                    // A text panel belongs in the PDF only; without one it is in no file.
                    (Content::Text(_), None) if !formats.pdf => {
                        Some(reason("reports.csv_no_table", "a text panel holds no table for a CSV file"))
                    }
                    (Content::Results(_), None) if !formats.pdf => {
                        Some(reason("reports.no_data", "no data in the time range"))
                    }
                    (Content::Unavailable { code, message, .. }, None) if !formats.pdf => {
                        Some(reason(code, message.clone()))
                    }
                    _ => None,
                }
            } else {
                None
            };
            let pdf_reason = drawn_as.map(|(code, message)| reason(&code, message));
            let missing = (formats.pdf && !in_pdf) || csv_reason.is_some() || (!in_pdf && names.is_empty());
            PanelOutcome {
                panel_id: panel.id.clone(),
                title,
                result: if missing { PanelResult::LeftOut } else { PanelResult::Included },
                pdf: in_pdf,
                csv: names,
                reason: pdf_reason.or(csv_reason),
            }
        })
        .collect()
}

/// The outcome of files that were made, with their names.
pub fn made(g: &Gathered, formats: Formats<'_>, pdf_file: Option<String>, csv_file: Option<String>) -> ReportOutcome {
    ReportOutcome { made: true, pdf_file, csv_file, panels: panels(g, formats) }
}

/// The outcome of a run that stopped before its files: what each panel would have been.
pub fn not_made(g: &Gathered, formats: Formats<'_>) -> ReportOutcome {
    let mut panels = panels(g, formats);
    for p in &mut panels {
        p.pdf = false;
        p.csv.clear();
    }
    ReportOutcome { made: false, pdf_file: None, csv_file: None, panels }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::steps::NamedFrame;
    use crate::reports::gather::{PanelOut, Results};
    use crate::shapes::{DocumentSet, Field, FieldType, Frame, TimeRange};
    use serde_json::{Value, json};

    fn frame() -> Frame {
        Frame::new(vec![Field {
            name: "Umsatz".into(),
            field_type: FieldType::Number,
            unit: None,
            values: vec![json!(1.5)],
            labels: None,
        }])
        .unwrap()
    }

    fn panel(id: &str, kind: &str, title: &str, content: Content) -> PanelOut {
        PanelOut {
            id: id.into(),
            title: title.into(),
            kind: kind.into(),
            options: Value::Null,
            field_config: Value::Null,
            unit: None,
            content,
        }
    }

    fn table() -> Content {
        Content::Results(Results {
            frames: vec![NamedFrame { name: "A".into(), frame: frame() }],
            ..Default::default()
        })
    }

    fn documents() -> Content {
        let docs = DocumentSet {
            documents: vec![json!({ "kunde": "Nord" }).into()],
            schema: vec![],
            next_cursor: None,
            truncated: None,
            notices: vec![],
            executed_query: None,
            distributable: false,
        };
        Content::Results(Results { documents: vec![("A".into(), docs)], ..Default::default() })
    }

    fn gathered(panels: Vec<PanelOut>) -> Gathered {
        Gathered {
            dashboard_title: "Lager".into(),
            range: TimeRange { from: 0, to: 1 },
            zone: chrono_tz::UTC,
            variables: Default::default(),
            constants: Default::default(),
            panels,
        }
    }

    fn sample() -> Gathered {
        gathered(vec![
            panel("p1", "table", "Umsatz je Region", table()),
            panel("p2", "documents", "Top-Kunden", documents()),
            panel("p3", "text", "Hinweis", Content::Text("vorläufig".into())),
            panel("p4", "timeseries", "Leer", Content::Results(Results::default())),
            panel(
                "p5",
                "",
                "",
                Content::Unavailable {
                    code: "reports.panel_removed".into(),
                    message: "this panel is no longer on the dashboard".into(),
                    params: Default::default(),
                },
            ),
            panel(
                "p6",
                "stat",
                "Summe",
                Content::Unavailable {
                    code: "steps.timeout".into(),
                    message: "step 1: the steps took too long".into(),
                    params: Default::default(),
                },
            ),
        ])
    }

    fn short(o: &PanelOutcome) -> (&str, PanelResult, bool, usize, Option<&str>) {
        (o.panel_id.as_str(), o.result, o.pdf, o.csv.len(), o.reason.as_ref().map(|r| r.code.as_str()))
    }

    #[test]
    fn each_panel_says_where_it_is_and_why_not() {
        let out = panels(&sample(), Formats { pdf: true, csv: true, csv_one: None });
        let got: Vec<_> = out.iter().map(short).collect();
        assert_eq!(
            got,
            [
                ("p1", PanelResult::Included, true, 1, None),
                ("p2", PanelResult::LeftOut, true, 0, Some("reports.csv_needs_projection")),
                ("p3", PanelResult::Included, true, 0, None),
                ("p4", PanelResult::LeftOut, false, 0, Some("reports.no_data")),
                ("p5", PanelResult::LeftOut, false, 0, Some("reports.panel_removed")),
                ("p6", PanelResult::Failed, false, 0, Some("steps.timeout")),
            ]
        );
        assert_eq!(out[0].csv, ["Umsatz-je-Region.csv"]);
        assert_eq!(out[0].title, "Umsatz je Region");
        // No value of a result ever reaches the outcome.
        let json = serde_json::to_string(&out).unwrap();
        assert!(!json.contains("Nord") && !json.contains("1.5") && !json.contains("vorläufig"), "{json}");
    }

    #[test]
    fn a_pdf_only_report_leaves_no_csv_reasons() {
        let out = panels(&sample(), Formats { pdf: true, csv: false, csv_one: None });
        let got: Vec<_> = out.iter().map(short).collect();
        assert_eq!(got[1], ("p2", PanelResult::Included, true, 0, None));
        assert_eq!(got[2], ("p3", PanelResult::Included, true, 0, None));
    }

    #[test]
    fn a_csv_only_report_names_panels_without_a_table() {
        let out = panels(&sample(), Formats { pdf: false, csv: true, csv_one: None });
        let got: Vec<_> = out.iter().map(short).collect();
        assert_eq!(got[0], ("p1", PanelResult::Included, false, 1, None));
        assert_eq!(got[1], ("p2", PanelResult::LeftOut, false, 0, Some("reports.csv_needs_projection")));
        assert_eq!(got[2], ("p3", PanelResult::LeftOut, false, 0, Some("reports.csv_no_table")));
        assert_eq!(got[3], ("p4", PanelResult::LeftOut, false, 0, Some("reports.no_data")));
        assert_eq!(got[4], ("p5", PanelResult::LeftOut, false, 0, Some("reports.panel_removed")));
    }

    #[test]
    fn a_run_stopped_by_a_panel_names_it_and_no_file() {
        let out = panels(&sample(), Formats { pdf: true, csv: true, csv_one: Some("Lager.csv") });
        assert_eq!(out[0].csv, ["Lager.csv"], "one file for every query");
        let out = not_made(&sample(), Formats { pdf: true, csv: true, csv_one: None });
        assert!(!out.made && out.pdf_file.is_none() && out.csv_file.is_none());
        assert!(out.panels.iter().all(|p| !p.pdf && p.csv.is_empty()));
        assert_eq!(out.panels[5].result, PanelResult::Failed);
        assert_eq!(out.panels[0].result, PanelResult::Included);
    }
}
