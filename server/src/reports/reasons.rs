//! The reasons a report's panel is missing that a person can act on, in the report's language: for
//! the PDF of a preview and the mail to the creator, and for that mail why a run failed at all.
//! Other reasons read as their English text; in the browser every reason goes through the catalogs (`ui/src/features/reports/reasons.ts`).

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
            format!("Die Variable {name} hat keinen Wert: Für sie gibt es nichts zur Auswahl.")
        }
        "variables.no_options" => format!("The variable {name} has no value: there is nothing to choose from."),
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

/// Why a run failed: code, German, English. The words are the UI's (`reports.reason.*` and
/// `datasources.reason.mail.*`), without what the mail server answered: that is for server admins.
const RUN_REASONS: &[(&str, &str, &str)] = &[
    ("reports.dashboard_unavailable", "Das Dashboard gibt es nicht mehr.", "The dashboard no longer exists."),
    ("reports.panels_invalid", "Wähle mindestens ein Panel.", "Pick at least one panel."),
    (
        "reports.panel_unknown",
        "Ein gewähltes Panel gibt es im Dashboard nicht mehr.",
        "A chosen panel is no longer on the dashboard.",
    ),
    (
        "reports.panel_link_missing",
        "Ein Bibliothekspanel oder eine Auswertung fehlt.",
        "A library panel or a saved analysis is missing.",
    ),
    (
        "reports.time_unit_unsupported",
        "Geschäftsjahre und -quartale sind in Berichten nicht möglich.",
        "Fiscal years and quarters do not work in reports.",
    ),
    ("reports.time_range_reversed", "Der Zeitraum endet vor seinem Anfang.", "The time range ends before it starts."),
    (
        "reports.results_too_large",
        "Die Ergebnisse sind zu groß für einen Bericht.",
        "The results are too large for a report.",
    ),
    ("reports.query_missing", "Eine Abfrage hat keine Antwort geliefert.", "A query gave no answer."),
    ("reports.render_failed", "Die Dateien konnten nicht erzeugt werden.", "The files could not be made."),
    (
        "reports.attachment_too_large",
        "Die Dateien sind zu groß für eine E-Mail.",
        "The files are too large for a mail.",
    ),
    (
        "reports.nothing_to_send",
        "Es gab weder eine PDF noch eine Tabelle für CSV.",
        "There was neither a PDF nor a table for CSV.",
    ),
    (
        "reports.no_recipients",
        "Kein Empfänger darf den Bericht gerade bekommen.",
        "No recipient may get the report right now.",
    ),
    ("reports.all_refused", "Der Mailserver hat alle Empfänger abgelehnt.", "The mail server refused every recipient."),
    ("reports.internal", "Fehler auf dem Server (siehe Log).", "A fault on the server (see its log)."),
    ("mail.not_configured", "Es ist kein Mailserver eingerichtet.", "No mail server is set up."),
    ("mail.connection_lost", "Die Verbindung zum Mailserver brach ab.", "The connection to the mail server broke."),
    ("mail.no_answer", "Der Mailserver hat nicht rechtzeitig geantwortet.", "The mail server did not answer in time."),
    ("mail.not_smtp", "An diesem Port antwortet kein Mailserver.", "No mail server answers at this port."),
    ("mail.refused", "Der Mailserver hat die Verbindung abgelehnt.", "The mail server refused the connection."),
    ("mail.starttls_missing", "Der Mailserver bietet kein STARTTLS an.", "The mail server does not offer STARTTLS."),
    ("mail.tls_failed", "Die TLS-Verbindung kam nicht zustande.", "The TLS connection failed."),
    (
        "mail.certificate_invalid",
        "Dem Zertifikat des Mailservers vertraut dieser Computer nicht.",
        "This computer does not trust the certificate of the mail server.",
    ),
    (
        "mail.auth_unsupported",
        "Der Mailserver bietet keine Anmeldung mit PLAIN oder LOGIN an. Lass Benutzer und Passwort leer, wenn er ohne annimmt.",
        "The mail server offers no sign-in with PLAIN or LOGIN. Leave user and password empty if it takes mail without.",
    ),
    (
        "mail.auth_rejected",
        "Anmeldung am Mailserver abgelehnt. Prüfe Benutzer und Passwort.",
        "The mail server refused the sign-in. Check user and password.",
    ),
    (
        "mail.auth_required",
        "Der Mailserver verlangt Benutzer und Passwort.",
        "The mail server wants a user and password.",
    ),
    (
        "mail.sender_rejected",
        "Der Mailserver lehnt diese Absenderadresse ab.",
        "The mail server refuses this sender address.",
    ),
    ("mail.message_rejected", "Der Mailserver hat die Nachricht abgelehnt.", "The mail server refused the message."),
    (
        "mail.host_invalid",
        "Gib den Hostnamen oder die Adresse des Mailservers ein.",
        "Enter the host name or address of the mail server.",
    ),
];

/// Why a run failed, for the mail to the creator; `None` for a code without a text here.
pub fn run_text(code: &str, params: &BTreeMap<String, String>, language: ReportLanguage) -> Option<String> {
    text(code, params, language).or_else(|| {
        let (_, de, en) = RUN_REASONS.iter().find(|(known, _, _)| *known == code)?;
        Some(if language == ReportLanguage::De { *de } else { *en }.to_string())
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

    #[test]
    fn failed_runs_read_as_in_the_ui() {
        let catalogs = [
            (
                ReportLanguage::De,
                include_str!("../../../ui/src/i18n/de/reports.json"),
                include_str!("../../../ui/src/i18n/de/start/datasources.json"),
            ),
            (
                ReportLanguage::En,
                include_str!("../../../ui/src/i18n/en/reports.json"),
                include_str!("../../../ui/src/i18n/en/start/datasources.json"),
            ),
        ];
        for (language, reports, sources) in catalogs {
            let read = |json: &str| serde_json::from_str::<serde_json::Value>(json).unwrap();
            let (reports, sources) = (read(reports), read(sources));
            for (code, _, _) in RUN_REASONS {
                let ui = match code.strip_prefix("reports.") {
                    Some(rest) => reports[format!("reports.reason.{rest}")].as_str(),
                    None => sources[format!("datasources.reason.{code}")].as_str(),
                };
                let ui = ui.unwrap_or_else(|| panic!("{code} has no text in the catalog"));
                let ui = ui.replace(": {detail}", ".").replace(": {reply}", ".").replace(" ({reply})", "");
                assert_eq!(run_text(code, &BTreeMap::new(), language), Some(ui), "{code}");
            }
        }
        assert_eq!(run_text("steps.timeout", &BTreeMap::new(), ReportLanguage::De), None);
    }
}
