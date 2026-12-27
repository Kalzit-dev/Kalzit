//! CSV, JSON and NDJSON files in an allowed directory. A file's query is empty: the source names the
//! file, so every question is a file of its own.

use std::path::PathBuf;

use reqwest::Url;
use serde_json::{Value, json};

use super::{Adapter, Asked, Case, DOCUMENT_FIELDS, Endpoint, Known, Mode, Param, RANGE, Source, T, documents};
use crate::shapes::Shape;

pub(super) struct Files;

struct Directory {
    dir: PathBuf,
}

const CSV: &str = "ort;hoehe\nÖsterreich;12,5\n;7,25\n";

/// One document per line.
fn lines(documents: &Value) -> String {
    documents.as_array().unwrap().iter().map(|d| format!("{d}\n")).collect()
}

#[async_trait::async_trait(?Send)]
impl Adapter for Files {
    fn kind(&self) -> &'static str {
        "file"
    }

    fn left_out(&self, case: Case, _mode: Mode) -> Option<&'static str> {
        (case == Case::WrongLogin).then_some("a file has no login")
    }

    async fn start(&self, app: &T, _server: Option<Url>) -> Box<dyn Endpoint> {
        let dir = app.dir.path().join("dateien");
        std::fs::create_dir_all(&dir).unwrap();
        app.set("datasources.file_dirs", json!([dir.to_string_lossy()]));
        Box::new(Directory { dir })
    }
}

impl Directory {
    /// The source of the file `name`, which holds `content`.
    fn file(&self, name: &str, format: &str, content: &str) -> Source {
        let path = self.dir.join(name);
        std::fs::write(&path, content).unwrap();
        Source { settings: json!({ "path": path.to_string_lossy(), "format": format }), secrets: json!({}) }
    }
}

#[async_trait::async_trait(?Send)]
impl Endpoint for Directory {
    fn source(&self) -> Source {
        self.file("orte.csv", "csv", CSV)
    }

    fn connected(&self) -> (&'static str, Vec<(&'static str, Param)>) {
        let bytes = Param::Is(CSV.len().to_string());
        ("health.file_readable", vec![("format", Param::Is("CSV".into())), ("bytes", bytes)])
    }

    fn rows(&self, n: usize) -> Vec<Asked> {
        let rows: Vec<Value> = (1..=n).map(|i| json!({ "n": i })).collect();
        let csv: String = std::iter::once("n\n".to_string()).chain((1..=n).map(|i| format!("{i}\n"))).collect();
        let rows = Value::from(rows);
        [("csv", csv), ("json", rows.to_string()), ("ndjson", lines(&rows))]
            .into_iter()
            .map(|(format, content)| Asked {
                source: self.file(&format!("zahlen-{n}.{format}"), format, &content),
                query: json!({}),
                range: RANGE,
            })
            .collect()
    }

    fn shaped(&self, shape: Shape) -> Vec<(Asked, Value)> {
        let asked = |source: Source| Asked { source, query: json!({}), range: RANGE };
        match shape {
            Shape::Frame => {
                let fields = json!([
                    { "name": "ort", "type": "string", "values": ["Österreich", null] },
                    { "name": "hoehe", "type": "number", "values": [12.5, 7.25] }
                ]);
                vec![(asked(self.source()), fields)]
            }
            _ => {
                let docs = documents();
                vec![
                    (asked(self.file("orte.json", "json", &docs.to_string())), docs.clone()),
                    (asked(self.file("orte.ndjson", "ndjson", &lines(&docs))), docs),
                ]
            }
        }
    }

    fn schemas(&self) -> Vec<(Source, Known)> {
        let docs = documents();
        vec![
            (self.source(), Known::Table { name: "orte.csv".into(), columns: vec!["ort", "hoehe"] }),
            (self.file("orte.json", "json", &docs.to_string()), Known::Fields(DOCUMENT_FIELDS)),
            (self.file("orte.ndjson", "ndjson", &lines(&docs)), Known::Fields(DOCUMENT_FIELDS)),
        ]
    }
}
