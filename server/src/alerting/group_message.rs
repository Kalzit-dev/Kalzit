//! The message of a group of instances across rules (docs/PLAN.md section 13, "Routing, Gruppierung, Eskalation"; webhook
//! payload `version: 2`), the payload stored in the outbox ([`Payload`]: a direct rule's message
//! or a group's), and the short form Slack and Teams render ([`Digest`]). Only reduced values,
//! never rows, documents or nodes of a result.

use serde::{Deserialize, Serialize};

use super::eval::{Event, Labels};
use super::message::{
    self, Instance, Links, Message, Organization, RuleInfo, event_word, instance_detail, instance_line, instance_row,
    instance_table, plain_labels,
};
use crate::mail::message::Content;
use crate::mail::templates::{self, Brand, Details, Lang, Mail, Tone};

/// The webhook payload's version of a group's message.
pub const VERSION: u32 = 2;
/// Instances a group's message writes out in mail and webhook; the rest are counted.
pub const MAX_ALERTS: usize = 20;
/// Instances Slack and Teams write out.
pub const MAX_CHAT_ALERTS: usize = 10;

/// A step on the way to the group's policy.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathItem {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyRef {
    pub id: String,
    pub name: String,
    pub path: Vec<PathItem>,
}

/// What kind of message a group sends.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// Changes since the group's last message (stage `0`).
    Change,
    /// The group again without changes (stage: the repetition's number).
    Repeat,
    /// An escalation step (stage `e1` to `e3`).
    Escalation,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupInfo {
    pub id: String,
    pub key: String,
    pub labels: Labels,
    pub catch_all: bool,
    pub policy: PolicyRef,
    pub kind: Kind,
    pub stage: String,
    /// The escalation step of an escalation, else 0.
    pub level: u32,
    /// The repetition's number of a repeat, else 0.
    pub repeat: u32,
    pub firing_since: Option<i64>,
}

/// One instance of a group's message, with its rule.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    #[serde(flatten)]
    pub instance: Instance,
    /// Changed since the group's last message; false for instances that keep firing.
    pub changed: bool,
    pub rule: RuleInfo,
    pub links: Links,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupLinks {
    /// "Stummschalten" with the group's labels as matchers.
    pub silence: Option<String>,
    /// Alerting's start page (`{public}/alerting`), the "Alle anzeigen" link when alerts were
    /// left out of the message.
    pub alerts: Option<String>,
}

impl GroupLinks {
    pub fn new(public: Option<&str>, group_labels: &Labels) -> Self {
        let Some(public) = public else { return Self::default() };
        let mut silence = url::Url::parse(&format!("{public}/alerting/silences/new")).ok();
        if let Some(url) = silence.as_mut() {
            let mut query = url.query_pairs_mut();
            for (k, v) in group_labels {
                query.append_pair("label", &format!("{k}={v}"));
            }
        }
        GroupLinks { silence: silence.map(|u| u.to_string()), alerts: Some(format!("{public}/alerting")) }
    }
}

/// The message of one group to one contact point.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupMessage {
    pub version: u32,
    /// As `Kalzit-Event` names it: the most important event of the changed instances, `reminder`
    /// for a repeat, `escalation` for an escalation step.
    pub event: String,
    pub delivery_id: String,
    pub organization: Organization,
    pub group: GroupInfo,
    /// Changed instances first, then the ones that keep firing.
    pub alerts: Vec<Alert>,
    /// Instances beyond [`MAX_ALERTS`] or `alerting.webhook_max_bytes`.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub omitted_alerts: usize,
    /// Parts were shortened or left out so the webhook body stays within
    /// `alerting.webhook_max_bytes` (see [`GroupMessage::webhook_body`]).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub truncated: bool,
    pub links: GroupLinks,
    pub sent_at: i64,
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

impl GroupMessage {
    /// The JSON body of a webhook, never more than `max_bytes`, as `Message::webhook_body`:
    /// alerts are left out from the end (`omittedAlerts`); when even the first alone is too
    /// large, `truncated` is set and its label values are shortened, then labels, errors and the
    /// rule's description and labels left out, then every alert, then the group's labels; at
    /// last only the identifying fields remain.
    pub fn webhook_body(&self, max_bytes: usize) -> Vec<u8> {
        let encode = |m: &GroupMessage| serde_json::to_vec(m).expect("a message always serializes");
        let mut message = self.clone();
        loop {
            let body = encode(&message);
            if body.len() <= max_bytes {
                return body;
            }
            if message.alerts.len() <= 1 {
                break;
            }
            let over = body.len() - max_bytes;
            let per = body.len() / message.alerts.len().max(1);
            let drop = (over / per.max(1)).clamp(1, message.alerts.len() - 1);
            message.alerts.truncate(message.alerts.len() - drop);
            message.omitted_alerts += drop;
        }
        message.truncated = true;
        let short = |value: &mut String| {
            if value.chars().count() > message::SHORT_LABEL_CHARS {
                let kept: String = value.chars().take(message::SHORT_LABEL_CHARS - 1).collect();
                *value = kept + "…";
            }
        };
        let steps: [&dyn Fn(&mut GroupMessage); 5] = [
            &|m| {
                for a in &mut m.alerts {
                    a.instance.labels.values_mut().for_each(short);
                }
                m.group.labels.values_mut().for_each(short);
            },
            &|m| {
                for a in &mut m.alerts {
                    a.instance.labels.clear();
                    a.instance.error = None;
                }
            },
            &|m| {
                for a in &mut m.alerts {
                    a.rule.description.clear();
                    a.rule.labels.clear();
                }
            },
            &|m| {
                m.omitted_alerts += m.alerts.len();
                m.alerts.clear();
            },
            &|m| {
                m.group.labels.clear();
                m.links.silence = None;
            },
        ];
        for step in steps {
            step(&mut message);
            let body = encode(&message);
            if body.len() <= max_bytes {
                return body;
            }
        }
        // Only what identifies the message; far below the smallest allowed limit (1024 bytes).
        serde_json::to_vec(&serde_json::json!({
            "version": message.version,
            "event": message.event,
            "deliveryId": message.delivery_id,
            "organization": { "id": message.organization.id },
            "group": { "id": message.group.id, "policy": { "id": message.group.policy.id }, "stage": message.group.stage },
            "alerts": [],
            "omittedAlerts": message.omitted_alerts,
            "truncated": true,
            "sentAt": message.sent_at,
        }))
        .expect("a message always serializes")
    }

    fn total(&self) -> usize {
        self.alerts.len() + self.omitted_alerts
    }

    /// "Feuert", "Eskaliert, Stufe 1".
    fn state(&self, lang: Lang) -> String {
        match (self.group.kind, lang) {
            (Kind::Escalation, Lang::De) => format!("Eskaliert, Stufe {}", self.group.level),
            (Kind::Escalation, Lang::En) => format!("Escalated, step {}", self.group.level),
            _ => event_word(&self.event, lang).to_string(),
        }
    }

    /// "3 Instanzen".
    fn count(&self, lang: Lang) -> String {
        match (self.total(), lang) {
            (1, Lang::De) => "1 Instanz".to_string(),
            (n, Lang::De) => format!("{n} Instanzen"),
            (1, Lang::En) => "1 instance".to_string(),
            (n, Lang::En) => format!("{n} instances"),
        }
    }

    /// "[Feuert] 3 Instanzen · Lager-API Latenz p95 · MouseWerk", "[Eskaliert, Stufe 1] …".
    pub fn subject(&self, lang: Lang) -> String {
        let (state, count) = (self.state(lang), self.count(lang));
        format!("[{state}] {count} · {} · {}", self.group_name(), self.organization.name)
    }

    /// The group in short: the values of its labels, or its policy's name.
    pub fn group_name(&self) -> String {
        if self.group.labels.is_empty() || self.group.labels.len() > 3 {
            return self.group.policy.name.clone();
        }
        self.group.labels.values().cloned().collect::<Vec<_>>().join(", ")
    }

    fn path_text(&self) -> String {
        self.group.policy.path.iter().map(|p| p.name.as_str()).collect::<Vec<_>>().join(" › ")
    }

    /// "Richtlinie Standard › Lager · Gruppe alertname=… · feuert seit 14:02".
    fn context_line(&self, lang: Lang, zone: Option<&str>) -> String {
        let mut parts = vec![match lang {
            Lang::De => format!("Richtlinie {}", self.path_text()),
            Lang::En => format!("Policy {}", self.path_text()),
        }];
        if !self.group.labels.is_empty() {
            parts.push(match lang {
                Lang::De => format!("Gruppe {}", plain_labels(&self.group.labels)),
                Lang::En => format!("group {}", plain_labels(&self.group.labels)),
            });
        }
        if let Some(since) = self.group.firing_since {
            let at = templates::moment(since, zone, lang);
            parts.push(match lang {
                Lang::De => format!("feuert seit {at}"),
                Lang::En => format!("firing since {at}"),
            });
        }
        parts.join(" · ")
    }

    /// The single rule of the message, when all its instances come from one.
    fn single_rule(&self) -> Option<&Alert> {
        let first = self.alerts.first()?;
        self.alerts.iter().all(|a| a.rule.id == first.rule.id).then_some(first)
    }

    /// The headings of the message's sections and their alerts: changes first ("Neu seit der
    /// letzten Nachricht", "Behoben"), then the instances that keep firing.
    fn sections(&self, lang: Lang) -> Vec<(String, Vec<&Alert>)> {
        let de = lang == Lang::De;
        let mut out = Vec::new();
        let new: Vec<&Alert> =
            self.alerts.iter().filter(|a| a.changed && a.instance.event != Event::Resolved).collect();
        let resolved: Vec<&Alert> =
            self.alerts.iter().filter(|a| a.changed && a.instance.event == Event::Resolved).collect();
        let rest: Vec<&Alert> = self.alerts.iter().filter(|a| !a.changed).collect();
        match self.group.kind {
            Kind::Change => {
                if !new.is_empty() {
                    out.push((if de { "Neu seit der letzten Nachricht" } else { "New since the last message" }, new));
                }
                if !resolved.is_empty() {
                    out.push((if de { "Behoben" } else { "Resolved" }, resolved));
                }
                if !rest.is_empty() {
                    out.push((if de { "Feuert weiter" } else { "Still firing" }, rest));
                }
            }
            Kind::Repeat | Kind::Escalation => {
                let all: Vec<&Alert> = self.alerts.iter().collect();
                if !all.is_empty() {
                    out.push((if de { "Instanzen" } else { "Instances" }, all));
                }
            }
        }
        out.into_iter().map(|(h, a)| (h.to_string(), a)).collect()
    }

    /// The mail in `lang` (board Mails.dc.html, frame 11); times in `zone`. `contact` is the
    /// contact point's name, which tells people why they get it.
    pub fn mail(&self, lang: Lang, zone: Option<&str>, brand: &Brand, contact: Option<&str>) -> Content {
        let de = lang == Lang::De;
        let word = |de_word: &str, en_word: &str| if de { de_word.to_string() } else { en_word.to_string() };
        let escalated = self.group.kind == Kind::Escalation;
        let (level, count) = (self.group.level, self.count(lang));
        let labels = plain_labels(&self.group.labels);
        let heading = match (escalated, labels.is_empty(), lang) {
            (true, _, Lang::De) => format!("Stufe {level}: bisher hat niemand reagiert"),
            (true, _, Lang::En) => format!("Step {level}: nobody has reacted so far"),
            (false, false, Lang::De) => format!("{count} in der Gruppe {labels}"),
            (false, false, Lang::En) => format!("{count} in the group {labels}"),
            (false, true, Lang::De) => format!("{count} in der Richtlinie {}", self.group.policy.name),
            (false, true, Lang::En) => format!("{count} in the policy {}", self.group.policy.name),
        };
        let tables = self
            .sections(lang)
            .into_iter()
            .map(|(heading, alerts)| {
                let rows = alerts
                    .iter()
                    .map(|a| {
                        let (rule, i) = (&a.rule, &a.instance);
                        let (over, who) = if i.labels.is_empty() {
                            (None, rule.name.clone())
                        } else {
                            (Some(rule.name.clone()), plain_labels(&i.labels))
                        };
                        let text = format!("{} · {}", rule.name, instance_line(rule, i, lang, zone));
                        let mut row = instance_row(who, text, i, lang, zone, self.sent_at);
                        row.over = over;
                        // The rules of a group have conditions of their own.
                        row.more.push(format!("{}: {}", word("Bedingung", "Condition"), message::limit(rule, lang)));
                        row
                    })
                    .collect();
                let ended = alerts.iter().all(|a| a.instance.event == Event::Resolved);
                instance_table(Some(heading), &word("Regel · Instanz", "Rule · instance"), ended, rows, lang)
            })
            .collect();
        let after = match (self.omitted_alerts, lang) {
            (0, _) => Vec::new(),
            (n, Lang::De) => vec![format!("Und {n} weitere.")],
            (n, Lang::En) => vec![format!("And {n} more.")],
        };
        // The one button leads to the rule when there is one, else to all alerts.
        let all = self.links.alerts.clone().map(|url| (word("Alle anzeigen", "Show all"), url));
        let mut button = all.clone();
        let mut links = Vec::new();
        if let Some(single) = self.single_rule() {
            if let Some(url) = &single.links.rule {
                button = Some((word("Regel öffnen", "Open rule"), url.clone()));
                links.extend(all.filter(|_| self.omitted_alerts > 0));
            }
            links.extend(single.links.panel.clone().map(|url| (word("Panel öffnen", "Open panel"), url)));
            links.extend(single.rule.runbook_url.clone().map(|url| (word("Anleitung", "Runbook"), url)));
        }
        links.extend(self.links.silence.clone().map(|url| (word("Gruppe stummschalten", "Silence group"), url)));
        let mut note = message::reduced_only(lang).to_string();
        if self.omitted_alerts > 0 && self.links.alerts.is_some() {
            note.push_str(&match lang {
                Lang::De => {
                    format!(" Höchstens {MAX_ALERTS} Instanzen stehen in der Mail; „Alle anzeigen“ zeigt den Rest.")
                }
                Lang::En => format!(" At most {MAX_ALERTS} instances are in the mail; \"Show all\" shows the rest."),
            });
        }
        if escalated && self.links.silence.is_some() {
            let silence = word(
                "Stummschalten gilt als Übernehmen: danach eskaliert die Gruppe nicht weiter. ",
                "Silencing counts as taking over: after it the group does not escalate any further. ",
            );
            note.insert_str(0, &silence);
        }
        Mail {
            lang,
            subject: self.subject(lang),
            kind: if escalated {
                word("Alerting · Eskalation", "Alerting · Escalation")
            } else {
                word("Alerting · Gruppe", "Alerting · Group")
            },
            heading,
            paragraphs: vec![self.context_line(lang, zone)],
            facts: Vec::new(),
            button,
            note: Some((String::new(), note)),
            why: if escalated { self.why_escalated(contact, lang) } else { message::why(contact, lang) },
            org: Some(self.organization.name.clone()),
        }
        .render_with(
            brand,
            &Details {
                state: Some((if escalated { Tone::Warn } else { message::tone(&self.event) }, self.state(lang))),
                tables,
                after,
                links,
                ..Details::default()
            },
        )
    }

    /// Why somebody gets an escalation: the step, its policy and the contact point.
    fn why_escalated(&self, contact: Option<&str>, lang: Lang) -> String {
        let (level, policy) = (self.group.level, &self.group.policy.name);
        match (contact, lang) {
            (Some(name), Lang::De) => format!(
                "Du bekommst diese Mail über die Eskalationsstufe {level} der Richtlinie „{policy}“, weil deine \
                 Adresse im Kontaktpunkt „{name}“ steht."
            ),
            (None, Lang::De) => {
                format!("Du bekommst diese Mail über die Eskalationsstufe {level} der Richtlinie „{policy}“.")
            }
            (Some(name), Lang::En) => format!(
                "You get this mail through escalation step {level} of the policy \"{policy}\", because your address \
                 is in the contact point \"{name}\"."
            ),
            (None, Lang::En) => {
                format!("You get this mail through escalation step {level} of the policy \"{policy}\".")
            }
        }
    }

    fn digest(&self, lang: Lang, zone: Option<&str>) -> Digest {
        let de = lang == Lang::De;
        let changed = self.alerts.iter().filter(|a| a.changed).count();
        let mut subtitle = vec![self.organization.name.clone(), self.group.policy.name.clone()];
        if self.group.kind == Kind::Change && changed > 0 && changed < self.total() {
            let rest = self.total() - changed;
            subtitle.push(if de {
                format!("{changed} neu, {rest} weiter")
            } else {
                format!("{changed} new, {rest} still")
            });
        }
        let mut entries = Vec::new();
        for (_, alerts) in self.sections(lang) {
            for a in alerts {
                let tag = match (self.group.kind, a.changed, a.instance.event) {
                    (Kind::Change, true, Event::Resolved) => Some(if de { "behoben" } else { "resolved" }),
                    (Kind::Change, true, _) => Some(if de { "neu" } else { "new" }),
                    _ => None,
                };
                let who = if a.instance.labels.is_empty() { String::new() } else { plain_labels(&a.instance.labels) };
                entries.push(DigestEntry {
                    heading: a.rule.name.clone(),
                    labels: who,
                    text: instance_detail(&a.rule, &a.instance, lang, zone),
                    tag: tag.map(str::to_string),
                    link: a.links.rule.clone(),
                });
            }
        }
        let title = self.subject(lang);
        let title = title.rsplit_once(" · ").map_or(title.clone(), |(t, _)| t.to_string());
        let mut buttons = Vec::new();
        if let Some(single) = self.single_rule() {
            if let Some(url) = &single.links.rule {
                buttons.push((if de { "Regel öffnen" } else { "Open rule" }.to_string(), url.clone()));
            }
            if let Some(url) = &single.links.panel {
                buttons.push((if de { "Panel öffnen" } else { "Open panel" }.to_string(), url.clone()));
            }
        }
        if let Some(url) = &self.links.silence {
            buttons.push((if de { "Stummschalten" } else { "Silence" }.to_string(), url.clone()));
        }
        Digest {
            title,
            subtitle: subtitle.join(" · "),
            entries,
            more: self.omitted_alerts,
            more_link: self.links.alerts.clone(),
            buttons,
            lang,
        }
    }
}

/// A message as the outbox stores and sends it: a direct rule's (`version: 1`) or a group's
/// (`version: 2`). Serialized as the message itself.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Payload {
    Rule(Message),
    Group(GroupMessage),
}

/// One history entry a delivery attempt writes per instance.
pub struct HistoryEntry<'a> {
    pub rule_id: &'a str,
    pub rule_name: &'a str,
    pub fingerprint: &'a str,
    pub labels: &'a Labels,
    pub event: &'a str,
}

impl Payload {
    /// The stored JSON: `version: 2` is a group's message, anything else a rule's.
    pub fn parse(text: &str) -> Result<Self, serde_json::Error> {
        let value: serde_json::Value = serde_json::from_str(text)?;
        if value.get("version").and_then(serde_json::Value::as_u64) == Some(u64::from(VERSION)) {
            Ok(Payload::Group(serde_json::from_value(value)?))
        } else {
            Ok(Payload::Rule(serde_json::from_value(value)?))
        }
    }

    pub fn event(&self) -> &str {
        match self {
            Payload::Rule(m) => &m.event,
            Payload::Group(m) => &m.event,
        }
    }

    pub fn delivery_id(&self) -> &str {
        match self {
            Payload::Rule(m) => &m.delivery_id,
            Payload::Group(m) => &m.delivery_id,
        }
    }

    pub fn webhook_body(&self, max_bytes: usize) -> Vec<u8> {
        match self {
            Payload::Rule(m) => m.webhook_body(max_bytes),
            Payload::Group(m) => m.webhook_body(max_bytes),
        }
    }

    pub fn mail(&self, lang: Lang, zone: Option<&str>, brand: &Brand, contact: Option<&str>) -> Content {
        match self {
            Payload::Rule(m) => m.mail(lang, zone, brand, contact),
            Payload::Group(m) => m.mail(lang, zone, brand, contact),
        }
    }

    /// The short form Slack and Teams render, with at most [`MAX_CHAT_ALERTS`] instances.
    pub fn digest(&self, lang: Lang, zone: Option<&str>) -> Digest {
        let mut digest = match self {
            Payload::Rule(m) => rule_digest(m, lang, zone),
            Payload::Group(m) => m.digest(lang, zone),
        };
        if digest.entries.len() > MAX_CHAT_ALERTS {
            digest.more += digest.entries.len() - MAX_CHAT_ALERTS;
            digest.entries.truncate(MAX_CHAT_ALERTS);
        }
        digest
    }

    /// The entries a delivery attempt writes to the history: one per instance, or one without a
    /// rule for a message without instances (a test send).
    pub fn history_entries(&self) -> Vec<HistoryEntry<'_>> {
        match self {
            Payload::Rule(m) => m
                .instances
                .iter()
                .map(|i| HistoryEntry {
                    rule_id: &m.rule.id,
                    rule_name: &m.rule.name,
                    fingerprint: &i.fingerprint,
                    labels: &i.labels,
                    event: i.event.as_str(),
                })
                .collect(),
            // A change records the instances that changed, not the ones shown with them.
            Payload::Group(m) => m
                .alerts
                .iter()
                .filter(|a| m.group.kind != Kind::Change || a.changed)
                .map(|a| HistoryEntry {
                    rule_id: &a.rule.id,
                    rule_name: &a.rule.name,
                    fingerprint: &a.instance.fingerprint,
                    labels: &a.instance.labels,
                    event: if m.group.kind == Kind::Escalation { "escalation" } else { a.instance.event.as_str() },
                })
                .collect(),
        }
    }

    /// The group, its policy and the stage of a group's message.
    pub fn group(&self) -> Option<&GroupInfo> {
        match self {
            Payload::Group(m) => Some(&m.group),
            Payload::Rule(_) => None,
        }
    }
}

/// A direct rule's message in short.
fn rule_digest(m: &Message, lang: Lang, zone: Option<&str>) -> Digest {
    let de = lang == Lang::De;
    let word = event_word(&m.event, lang);
    let mut entries = Vec::new();
    if m.event == message::TEST_EVENT {
        entries.push(DigestEntry {
            heading: if de { "Testnachricht" } else { "Test message" }.to_string(),
            labels: String::new(),
            text: if de {
                "So sieht eine Benachrichtigung dieses Kontaktpunkts aus. Die Werte sind Beispiele."
            } else {
                "This is what a notification of this contact point looks like. The values are examples."
            }
            .to_string(),
            tag: None,
            link: None,
        });
    }
    for i in &m.instances {
        entries.push(DigestEntry {
            heading: m.rule.name.clone(),
            labels: if i.labels.is_empty() { String::new() } else { plain_labels(&i.labels) },
            text: instance_detail(&m.rule, i, lang, zone),
            tag: None,
            link: None,
        });
    }
    let mut buttons = Vec::new();
    if let Some(url) = &m.links.rule {
        buttons.push((if de { "Regel öffnen" } else { "Open rule" }.to_string(), url.clone()));
    }
    if let Some(url) = &m.links.panel {
        buttons.push((if de { "Panel öffnen" } else { "Open panel" }.to_string(), url.clone()));
    }
    if let Some(url) = &m.links.silence {
        buttons.push((if de { "Stummschalten" } else { "Silence" }.to_string(), url.clone()));
    }
    let subtitle = if m.rule.labels.is_empty() {
        m.organization.name.clone()
    } else {
        format!("{} · {}", m.organization.name, plain_labels(&m.rule.labels))
    };
    Digest {
        title: format!("[{word}] {}", m.rule.name),
        subtitle,
        entries,
        more: m.omitted_instances,
        more_link: m.links.rule.clone(),
        buttons,
        lang,
    }
}

/// A message in short, for Slack and Teams.
#[derive(Clone, Debug, PartialEq)]
pub struct Digest {
    pub title: String,
    pub subtitle: String,
    pub entries: Vec<DigestEntry>,
    /// Instances not written out.
    pub more: usize,
    pub more_link: Option<String>,
    /// Labels and links of the buttons.
    pub buttons: Vec<(String, String)>,
    pub lang: Lang,
}

#[derive(Clone, Debug, PartialEq)]
pub struct DigestEntry {
    /// The rule's name.
    pub heading: String,
    /// The instance's labels, empty without.
    pub labels: String,
    /// State, value and condition, and since when.
    pub text: String,
    /// "neu" or "behoben" in a change.
    pub tag: Option<String>,
    pub link: Option<String>,
}

impl Digest {
    /// "und 12 weitere" / "and 12 more".
    pub fn more_text(&self) -> Option<String> {
        (self.more > 0).then(|| match self.lang {
            Lang::De => format!("und {} weitere", self.more),
            Lang::En => format!("and {} more", self.more),
        })
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::alerting::eval::State;
    use crate::alerting::message::tests::flat;
    use crate::alerting::rule::{Condition, Reduce};
    use serde_json::json;

    fn rule(id: &str, name: &str) -> RuleInfo {
        RuleInfo {
            id: id.into(),
            name: name.into(),
            description: String::new(),
            runbook_url: Some("https://wiki.example/lager-api".into()),
            labels: [("team".to_string(), "lager".to_string())].into(),
            reduce: Reduce::parse(&json!({ "shape": "frame", "function": "max" })).unwrap(),
            condition: Condition::parse(&json!({ "op": "gt", "value": 1.5 })).unwrap(),
        }
    }

    fn alert(rule_id: &str, instance: &str, event: Event, state: State, value: f64, changed: bool) -> Alert {
        Alert {
            instance: Instance {
                fingerprint: format!("f-{instance}"),
                labels: [("instance".to_string(), instance.to_string())].into(),
                event,
                state,
                state_since: 1_794_319_260_000,
                value: Some(value),
                error: None,
                reminder: 0,
                reason: None,
            },
            changed,
            rule: rule(rule_id, "Lager-API Latenz p95"),
            links: Links::new(Some("https://kalzit.example"), rule_id, Some(("d", Some("p1")))),
        }
    }

    pub(crate) fn sample() -> GroupMessage {
        let group_labels: Labels = [("alertname".to_string(), "Lager-API Latenz p95".to_string())].into();
        GroupMessage {
            version: VERSION,
            event: "firing".into(),
            delivery_id: "0190-delivery".into(),
            organization: Organization { id: "o".into(), name: "MouseWerk".into() },
            group: GroupInfo {
                id: "g".into(),
                key: "k".into(),
                labels: group_labels.clone(),
                catch_all: false,
                policy: PolicyRef {
                    id: "p".into(),
                    name: "Lager kritisch".into(),
                    path: vec![
                        PathItem { id: "o".into(), name: "Standard".into() },
                        PathItem { id: "l".into(), name: "Lager".into() },
                        PathItem { id: "p".into(), name: "Lager kritisch".into() },
                    ],
                },
                kind: Kind::Change,
                stage: "0".into(),
                level: 0,
                repeat: 0,
                firing_since: Some(1_794_319_260_000),
            },
            alerts: vec![
                alert("r", "lager-api-3", Event::Firing, State::Firing, 1.62, true),
                alert("r", "lager-api-2", Event::Firing, State::Firing, 1.84, false),
                alert("r", "lager-api-1", Event::Firing, State::Firing, 1.57, false),
            ],
            omitted_alerts: 0,
            truncated: false,
            links: GroupLinks::new(Some("https://kalzit.example"), &group_labels),
            sent_at: 1_794_319_320_000,
        }
    }

    #[test]
    fn group_mails_put_changes_first_and_name_the_group() {
        let m = sample();
        let brand = Brand::kalzit("kalzit.example");
        let de = m.mail(Lang::De, Some("Europe/Berlin"), &brand, Some("Bereitschaft"));
        assert_eq!(de.subject, "[Feuert] 3 Instanzen · Lager-API Latenz p95 · MouseWerk");
        let text = flat(&de.text);
        assert!(
            text.contains(
                "Feuert Richtlinie Standard › Lager › Lager kritisch · Gruppe alertname=Lager-API Latenz p95"
            )
        );
        let new = text.find("Neu seit der letzten Nachricht:").unwrap();
        let still = text.find("Feuert weiter:").unwrap();
        let third = text.find("instance=lager-api-3").unwrap();
        assert!(new < third && third < still, "{text}");
        assert!(
            text.contains("Lager-API Latenz p95 · instance=lager-api-3: feuert, max = 1,62, Bedingung > 1,5"),
            "{text}"
        );
        assert!(text.contains("Regel öffnen: https://kalzit.example/alerting/rules/r"));
        assert!(
            text.contains("Gruppe stummschalten: https://kalzit.example/alerting/silences/new?label=alertname%3DLager-API+Latenz+p95"),
            "{text}"
        );

        let mut escalated = m.clone();
        escalated.group.kind = Kind::Escalation;
        escalated.group.level = 1;
        escalated.group.stage = "e1".into();
        escalated.event = "escalation".into();
        let de = escalated.mail(Lang::De, None, &brand, Some("Leitung"));
        assert_eq!(de.subject, "[Eskaliert, Stufe 1] 3 Instanzen · Lager-API Latenz p95 · MouseWerk");
        let why = "Du bekommst diese Mail über die Eskalationsstufe 1 der Richtlinie „Lager kritisch“, weil deine \
                   Adresse im Kontaktpunkt „Leitung“ steht.";
        assert!(flat(&de.text).contains(why), "{}", de.text);
        assert!(de.html.contains(">Stufe 1: bisher hat niemand reagiert</h1>"), "{}", de.html);
        assert!(de.html.contains(">Eskaliert, Stufe 1</td>") && de.html.contains(why), "{}", de.html);
        let en = escalated.mail(Lang::En, None, &brand, None);
        assert_eq!(en.subject, "[Escalated, step 1] 3 instances · Lager-API Latenz p95 · MouseWerk");
    }

    /// Board Mails.dc.html, frame 11: the shared frame, a heading and a table per section, and
    /// one button. At 20 long instances the HTML part stays below what Gmail cuts (102 KB).
    #[test]
    fn group_mails_have_the_shared_frame_and_a_table_per_section() {
        let mut m = sample();
        m.alerts.push(alert("r2", "lager-api-9", Event::Resolved, State::Ok, 0.4, true));
        let brand = Brand::kalzit("kalzit.example");
        let c = m.mail(Lang::De, Some("Europe/Berlin"), &brand, Some("Bereitschaft"));
        assert!(c.html.contains("class=\"k-card\"") && c.html.contains("src=\"cid:mark@kalzit\""), "{}", c.html);
        assert!(c.html.contains(">4 Instanzen in der Gruppe alertname=Lager-API Latenz p95</h1>"), "{}", c.html);
        let at = |needle: &str| c.html.find(needle).unwrap_or_else(|| panic!("{needle}: {}", c.html));
        assert!(at(">Neu seit der letzten Nachricht</h2>") < at(">Behoben</h2>"));
        assert!(at(">Behoben</h2>") < at(">Feuert weiter</h2>"));
        assert!(c.html.contains(">Lager-API Latenz p95<br><span class="), "{}", c.html);
        assert!(c.html.contains(">instance=lager-api-3</span>"), "{}", c.html);
        assert!(c.html.contains(">Bedingung: max &gt; 1,5</span>") && c.html.contains(">1,62</td>"), "{}", c.html);
        // Two rules: the button shows all alerts; one rule: it opens the rule.
        assert!(c.html.contains("class=\"k-btn\" href=\"https://kalzit.example/alerting\""), "{}", c.html);
        let c = sample().mail(Lang::De, None, &brand, None);
        assert!(c.html.contains("class=\"k-btn\" href=\"https://kalzit.example/alerting/rules/r\""), "{}", c.html);
        assert_eq!(c.html.matches("class=\"k-btn\"").count(), 1);

        let long = alert("r", &"n".repeat(200), Event::Firing, State::Firing, 1.6, true);
        m.alerts = vec![long; MAX_ALERTS];
        m.omitted_alerts = 12;
        let c = m.mail(Lang::De, None, &brand, None);
        assert!(c.html.contains("Und 12 weitere.") && c.html.contains("Höchstens 20 Instanzen"), "{}", c.html);
        assert!(c.html.len() < 60 * 1024, "{} bytes", c.html.len());
    }

    /// Route table 19 (board Redesign089): the links of a group's message are addresses the UI
    /// has; "Alle anzeigen" leads to the alerting start, there is no `/alerting/rules` page.
    #[test]
    fn group_links_lead_to_pages_the_ui_has() {
        let mut m = sample();
        assert_eq!(m.links.alerts.as_deref(), Some("https://kalzit.example/alerting"));
        let body: serde_json::Value = serde_json::from_slice(&m.webhook_body(256 * 1024)).unwrap();
        assert_eq!(body["links"]["alerts"], "https://kalzit.example/alerting");
        m.omitted_alerts = 4;
        let de = m.mail(Lang::De, None, &Brand::kalzit("kalzit.example"), None).text;
        // The address stands alone on the line after its words.
        let all = de.lines().skip_while(|line| *line != "Alle anzeigen:").nth(1);
        assert_eq!(all, Some("https://kalzit.example/alerting"), "{de}");
        assert_eq!(GroupLinks::new(None, &Labels::new()), GroupLinks::default());
    }

    #[test]
    fn version_2_bodies_carry_the_group_and_each_rule() {
        let m = sample();
        let body: serde_json::Value = serde_json::from_slice(&m.webhook_body(256 * 1024)).unwrap();
        assert_eq!(body["version"], 2);
        assert_eq!(body["group"]["policy"]["path"][1]["name"], "Lager");
        assert_eq!(body["group"]["stage"], "0");
        assert_eq!(body["group"]["kind"], "change");
        assert_eq!(body["alerts"][0]["changed"], true);
        assert_eq!(body["alerts"][0]["value"], 1.62);
        assert_eq!(body["alerts"][0]["rule"]["name"], "Lager-API Latenz p95");
        assert!(body.get("omittedAlerts").is_none());
        // Stored and read back as the same payload.
        let stored = serde_json::to_string(&Payload::Group(m.clone())).unwrap();
        assert_eq!(Payload::parse(&stored).unwrap(), Payload::Group(m.clone()));
        let rule = crate::alerting::message::tests::sample();
        let stored = serde_json::to_string(&Payload::Rule(rule.clone())).unwrap();
        assert_eq!(Payload::parse(&stored).unwrap(), Payload::Rule(rule));
        let mut many = m.clone();
        many.alerts = (0..100).map(|_| m.alerts[0].clone()).collect();
        let small = many.webhook_body(8192);
        assert!(small.len() <= 8192);
        let body: serde_json::Value = serde_json::from_slice(&small).unwrap();
        assert_eq!(body["alerts"].as_array().unwrap().len() + body["omittedAlerts"].as_u64().unwrap() as usize, 100);
        // The limit holds even when a single instance is larger.
        let mut big = m.clone();
        big.alerts.truncate(1);
        big.alerts[0].rule.description = "x".repeat(10_000);
        let body = big.webhook_body(4096);
        assert!(body.len() <= 4096, "{}", body.len());
        let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(body["truncated"], true);
        assert_eq!(body["alerts"][0]["rule"]["description"], "");
        // Even a limit no alert fits into is held.
        let tiny = big.webhook_body(1024);
        assert!(tiny.len() <= 1024, "{}", tiny.len());
        // History entries: one per instance, escalations named so.
        let mut escalated = m;
        escalated.group.kind = Kind::Escalation;
        let p = Payload::Group(escalated);
        assert!(p.history_entries().iter().all(|e| e.event == "escalation" && e.rule_id == "r"));
    }
}
