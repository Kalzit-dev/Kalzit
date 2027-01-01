//! A report's CSV files: one per table result (frame) of each panel, written like a CSV export
//! (`analysis::export::csv`: semicolons, decimal commas and a byte order mark in German, commas
//! and points in English; cells that could start a formula are defused). Documents, graphs and
//! traces are no tables: a panel shows them as a table only through an explicit step (`toFrame`,
//! a graph step with a table result, `spanTable`), else it is left out of the CSV files with the
//! reason. Several files go in one zip file.
//!
//! With `Report.csvOneFile` all these tables are one file instead: their rows one below the other,
//! with a column that names the query and, when the report has several panels, one that names the
//! panel (`one_file`).

use std::collections::BTreeSet;
use std::io::Write as _;

use super::gather::{Content, Gathered};
use super::model::ReportLanguage;
use crate::analysis::export::{self, Stacked};
use crate::shapes::ExportLanguage;

pub struct File {
    pub name: String,
    pub data: Vec<u8>,
}

/// A panel left out of the CSV files, and why.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeftOut {
    pub panel_id: String,
    pub panel: String,
    pub code: &'static str,
}

/// One CSV file a report holds: which panel's table (by position in `Gathered::panels` and among
/// the panel's frames) under which name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Planned {
    pub panel: usize,
    pub frame: usize,
    pub name: String,
}

/// The CSV files of `g` by name, without writing them, and the panels left out; with `one_file`
/// every table goes into the file of that name. The names and the panels left out do not depend on
/// the rows, so a preview cut to what a PDF draws plans the same files as a run.
pub fn plan(g: &Gathered, one_file: Option<&str>) -> (Vec<Planned>, Vec<LeftOut>) {
    let mut out = Vec::new();
    let mut left_out = Vec::new();
    let mut names = BTreeSet::new();
    for (index, panel) in g.panels.iter().enumerate() {
        let title = if panel.title.trim().is_empty() { panel.id.clone() } else { panel.title.clone() };
        let Content::Results(results) = &panel.content else {
            // Text panels hold no table; a panel that could not run fails the whole run first.
            continue;
        };
        if results.frames.is_empty() {
            if !results.documents.is_empty() || !results.graphs.is_empty() || !results.traces.is_empty() {
                left_out.push(LeftOut {
                    panel_id: panel.id.clone(),
                    panel: title,
                    code: "reports.csv_needs_projection",
                });
            }
            continue;
        }
        let several = results.frames.len() > 1;
        for (frame, f) in results.frames.iter().enumerate() {
            if let Some(name) = one_file {
                out.push(Planned { panel: index, frame, name: name.to_string() });
                continue;
            }
            let base = if several { format!("{title} {}", f.name) } else { title.clone() };
            let mut name = export::file_name(&base, "csv");
            let mut n = 2;
            while !names.insert(name.clone()) {
                name = export::file_name(&format!("{base} {n}"), "csv");
                n += 1;
            }
            out.push(Planned { panel: index, frame, name });
        }
    }
    (out, left_out)
}

/// The name of the attachment for `planned`: the one file itself, or the zip of several, named
/// like the report's PDF.
pub fn attachment_name(planned: &[Planned], pdf_name: &str) -> Option<String> {
    let first = planned.first()?;
    if planned.iter().all(|p| p.name == first.name) {
        return Some(first.name.clone());
    }
    Some(pdf_name.trim_end_matches(".pdf").to_string() + ".zip")
}

/// The CSV files of `g`, one per table, and the panels left out.
pub fn files(g: &Gathered, lang: ReportLanguage) -> (Vec<File>, Vec<LeftOut>) {
    let language = export_language(lang);
    let (planned, left_out) = plan(g, None);
    let out = planned
        .into_iter()
        .filter_map(|p| {
            let Content::Results(results) = &g.panels.get(p.panel)?.content else { return None };
            let f = results.frames.get(p.frame)?;
            Some(File { name: p.name, data: export::csv(&f.frame, language) })
        })
        .collect();
    (out, left_out)
}

fn export_language(lang: ReportLanguage) -> ExportLanguage {
    match lang {
        ReportLanguage::De => ExportLanguage::De,
        ReportLanguage::En => ExportLanguage::En,
    }
}

/// The one CSV file would be larger than a mail may carry; it is not written to its end.
#[derive(Debug, PartialEq, Eq)]
pub struct TooLarge;

/// Every table of `g` in one CSV file called `name`, and the panels left out; `None` without a
/// table. Panels of the same title are told apart by a number, as the files of `files` are.
pub fn one_file(
    g: &Gathered,
    lang: ReportLanguage,
    name: &str,
    max: usize,
) -> (Result<Option<File>, TooLarge>, Vec<LeftOut>) {
    let (planned, left_out) = plan(g, Some(name));
    if planned.is_empty() {
        return (Ok(None), left_out);
    }
    // Whether the panels are named depends on the report alone, never on the results, so its files
    // have the same columns in front at every run.
    let name_panels = g.panels.iter().filter(|p| !matches!(p.content, Content::Text(_))).count() > 1;
    let mut used = BTreeSet::new();
    let titles: Vec<String> = g
        .panels
        .iter()
        .enumerate()
        .map(|(index, panel)| {
            let base = if panel.title.trim().is_empty() { &panel.id } else { &panel.title };
            let mut title = base.clone();
            let mut n = 2;
            while planned.iter().any(|p| p.panel == index) && !used.insert(title.clone()) {
                title = format!("{base} {n}");
                n += 1;
            }
            title
        })
        .collect();
    let tables: Vec<Stacked<'_>> = planned
        .iter()
        .filter_map(|p| {
            let Content::Results(results) = &g.panels.get(p.panel)?.content else { return None };
            let f = results.frames.get(p.frame)?;
            let mut lead = vec![f.name.as_str()];
            if name_panels {
                lead.insert(0, titles[p.panel].as_str());
            }
            Some(Stacked { lead, frame: &f.frame })
        })
        .collect();
    let query = if lang == ReportLanguage::De { "Abfrage" } else { "Query" };
    let lead = if name_panels { vec!["Panel", query] } else { vec![query] };
    let data = export::csv_stacked(&lead, &tables, export_language(lang), max).map_err(|_| TooLarge);
    (data.map(|data| Some(File { name: name.to_string(), data })), left_out)
}

/// The files as one zip file.
pub fn zip(files: &[File]) -> Result<Vec<u8>, String> {
    use zip::write::SimpleFileOptions;
    let mut out = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for f in files {
        out.start_file(f.name.as_str(), options).map_err(|e| format!("the zip file: {e}"))?;
        out.write_all(&f.data).map_err(|e| format!("the zip file: {e}"))?;
    }
    Ok(out.finish().map_err(|e| format!("the zip file: {e}"))?.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::steps::NamedFrame;
    use crate::reports::gather::{PanelOut, Results};
    use crate::shapes::{DocumentSet, Field, FieldType, Frame, TimeRange};
    use serde_json::{Value, json};

    fn frame() -> Frame {
        Frame::new(vec![
            Field {
                name: "Region".into(),
                field_type: FieldType::String,
                unit: None,
                values: vec![json!("Nord"), json!("=SUM(A1)")],
                labels: None,
            },
            Field {
                name: "Umsatz".into(),
                field_type: FieldType::Number,
                unit: None,
                values: vec![json!(1234.5), json!(null)],
                labels: None,
            },
        ])
        .unwrap()
    }

    fn panel(id: &str, title: &str, content: Content) -> PanelOut {
        PanelOut {
            id: id.into(),
            title: title.into(),
            kind: "table".into(),
            options: Value::Null,
            field_config: Value::Null,
            unit: None,
            content,
        }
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

    #[test]
    fn one_file_per_table_documents_left_out_with_the_reason() {
        let docs = DocumentSet {
            documents: vec![json!({ "a": 1 }).into()],
            schema: vec![],
            next_cursor: None,
            truncated: None,
            notices: vec![],
            executed_query: None,
            distributable: false,
        };
        let g = gathered(vec![
            panel(
                "p1",
                "Umsatz je Region",
                Content::Results(Results {
                    frames: vec![NamedFrame { name: "A".into(), frame: frame() }],
                    ..Default::default()
                }),
            ),
            panel(
                "p2",
                "Umsatz je Region",
                Content::Results(Results {
                    frames: vec![NamedFrame { name: "A".into(), frame: frame() }],
                    ..Default::default()
                }),
            ),
            panel(
                "p3",
                "Bestellungen",
                Content::Results(Results { documents: vec![("A".into(), docs)], ..Default::default() }),
            ),
            panel("p4", "Notiz", Content::Text("Hallo".into())),
            panel(
                "p5",
                "Trace",
                Content::Results(Results { traces: vec![("A".into(), Default::default())], ..Default::default() }),
            ),
        ]);
        let (files, left_out) = files(&g, ReportLanguage::En);
        let names: Vec<&str> = files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["Umsatz-je-Region.csv", "Umsatz-je-Region-2.csv"]);
        let text = String::from_utf8(files[0].data.clone()).unwrap();
        assert_eq!(text, "\u{feff}Region,Umsatz\r\nNord,1234.5\r\n'=SUM(A1),\r\n");
        assert_eq!(
            left_out,
            [
                LeftOut { panel_id: "p3".into(), panel: "Bestellungen".into(), code: "reports.csv_needs_projection" },
                LeftOut { panel_id: "p5".into(), panel: "Trace".into(), code: "reports.csv_needs_projection" }
            ]
        );
        let de = super::files(&g, ReportLanguage::De).0;
        let text = String::from_utf8(de[0].data.clone()).unwrap();
        assert!(text.starts_with('\u{feff}') && text.contains("Nord;1234,5"), "{text}");
    }

    #[test]
    fn every_query_of_a_bar_panel_gets_its_file() {
        let second = Frame::new(vec![
            Field {
                name: "Region".into(),
                field_type: FieldType::String,
                unit: None,
                values: vec![json!("Süd")],
                labels: None,
            },
            Field {
                name: "Kosten".into(),
                field_type: FieldType::Number,
                unit: None,
                values: vec![json!(7)],
                labels: None,
            },
        ])
        .unwrap();
        let mut bars = panel(
            "p1",
            "Regionen",
            Content::Results(Results {
                frames: vec![
                    NamedFrame { name: "A".into(), frame: frame() },
                    NamedFrame { name: "B".into(), frame: second },
                ],
                ..Default::default()
            }),
        );
        bars.kind = "bar".into();
        let (files, left_out) = files(&gathered(vec![bars]), ReportLanguage::En);
        assert!(left_out.is_empty());
        let names: Vec<&str> = files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names.len(), 2, "{names:?}");
        assert!(names[0].contains('A') && names[1].contains('B'), "{names:?}");
        assert!(String::from_utf8_lossy(&files[1].data).contains("Kosten"));
    }

    fn field(name: &str, field_type: FieldType, values: Vec<Value>) -> Field {
        Field { name: name.into(), field_type, unit: None, values, labels: None }
    }

    fn queries(id: &str, title: &str, frames: Vec<(&str, Vec<Field>)>) -> PanelOut {
        let frames = frames
            .into_iter()
            .map(|(name, fields)| NamedFrame { name: name.into(), frame: Frame::new(fields).unwrap() });
        panel(id, title, Content::Results(Results { frames: frames.collect(), ..Default::default() }))
    }

    fn one(g: &Gathered, lang: ReportLanguage) -> String {
        let file = one_file(g, lang, "Lager.csv", usize::MAX).0.unwrap().unwrap();
        assert_eq!(file.name, "Lager.csv");
        String::from_utf8(file.data).unwrap()
    }

    #[test]
    fn one_file_holds_the_rows_of_every_query_under_all_their_columns() {
        let g = gathered(vec![queries(
            "p1",
            "Regionen",
            vec![
                (
                    "A",
                    vec![
                        field("Region", FieldType::String, vec![json!("Nord"), json!("=SUM(A1)")]),
                        field("Umsatz", FieldType::Number, vec![json!(1234.5), json!(null)]),
                    ],
                ),
                // The same names with other types: every value stays as its own query has it.
                (
                    "B",
                    vec![
                        field("Umsatz", FieldType::String, vec![json!("viel; sehr")]),
                        field("Stand", FieldType::Date, vec![json!(0)]),
                        field("Region", FieldType::Bool, vec![json!(true)]),
                    ],
                ),
                // Without rows it still brings its columns, whose names are no formulas either.
                ("C", vec![field("=X", FieldType::Number, vec![])]),
                ("=D", vec![field("Umsatz", FieldType::Int64, vec![json!("9007199254740993")])]),
            ],
        )]);
        assert_eq!(
            one(&g, ReportLanguage::De),
            "\u{feff}Abfrage;Region;Umsatz;Stand;'=X\r\nA;Nord;1234,5;;\r\nA;'=SUM(A1);;;\r\n\
             B;true;\"viel; sehr\";1970-01-01;\r\n'=D;;9007199254740993;;\r\n"
        );
        assert!(
            one(&g, ReportLanguage::En).starts_with("\u{feff}Query,Region,Umsatz,Stand,'=X\r\nA,Nord,1234.5,,\r\n")
        );
    }

    #[test]
    fn a_column_of_the_data_keeps_its_name_next_to_the_ones_in_front() {
        let twice = || {
            vec![
                field("query", FieldType::String, vec![json!("x")]),
                field("Query 2", FieldType::String, vec![json!("y")]),
                field("Value", FieldType::Number, vec![json!(1)]),
                field("Value", FieldType::Number, vec![json!(2)]),
            ]
        };
        let g = gathered(vec![queries("p1", "Last", vec![("A", twice()), ("B", twice())])]);
        assert_eq!(
            one(&g, ReportLanguage::En),
            "\u{feff}Query 3,query,Query 2,Value,Value\r\nA,x,y,1,2\r\nB,x,y,1,2\r\n"
        );
    }

    #[test]
    fn several_panels_are_named_and_what_is_no_table_is_left_out() {
        let sum = || vec![("A", vec![field("Summe", FieldType::Number, vec![json!(7)])])];
        let traces = Results { traces: vec![("A".into(), Default::default())], ..Default::default() };
        let mut g = gathered(vec![
            queries("p1", "+Summe", sum()),
            queries("p2", "+Summe", sum()),
            queries("p3", " ", sum()),
            panel("p4", "Trace", Content::Results(traces)),
            panel("p5", "Notiz", Content::Text("Hallo".into())),
        ]);
        assert_eq!(
            one(&g, ReportLanguage::De),
            "\u{feff}Panel;Abfrage;Summe\r\n'+Summe;A;7\r\n'+Summe 2;A;7\r\np3;A;7\r\n"
        );
        let (planned, left_out) = plan(&g, Some("Lager.csv"));
        assert_eq!(left_out.iter().map(|l| l.panel_id.as_str()).collect::<Vec<_>>(), ["p4"]);
        assert_eq!(attachment_name(&planned, "Lager.pdf").as_deref(), Some("Lager.csv"));
        assert_eq!(attachment_name(&plan(&g, None).0, "Lager.pdf").as_deref(), Some("Lager.zip"));
        g.panels.drain(..3);
        assert!(one_file(&g, ReportLanguage::De, "Lager.csv", usize::MAX).0.unwrap().is_none(), "no table, no file");
        assert_eq!(attachment_name(&[], "Lager.pdf"), None);
    }

    #[test]
    fn one_file_stops_at_its_limit() {
        // Few values, but a wide file: each query has columns of its own.
        let wide = |query: &str| -> Vec<Field> {
            (0..50).map(|c| field(&format!("{query}{c}"), FieldType::Number, vec![json!(1); 20])).collect()
        };
        let frames = ["A", "B", "C", "D"].map(|query| (query, wide(query)));
        let g = gathered(vec![queries("p1", "Breit", frames.into())]);
        let size = one(&g, ReportLanguage::En).len();
        let within = |max| one_file(&g, ReportLanguage::En, "Lager.csv", max).0.map(|f| f.is_some());
        assert_eq!((within(size), within(size - 1), within(0)), (Ok(true), Err(TooLarge), Err(TooLarge)));
    }

    #[test]
    fn several_files_go_in_a_zip() {
        let files = vec![
            File { name: "a.csv".into(), data: b"x\r\n".to_vec() },
            File { name: "b.csv".into(), data: b"y\r\n".to_vec() },
        ];
        let bytes = zip(&files).unwrap();
        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        assert_eq!(archive.len(), 2);
        let mut content = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("b.csv").unwrap(), &mut content).unwrap();
        assert_eq!(content, "y\r\n");
    }
}
