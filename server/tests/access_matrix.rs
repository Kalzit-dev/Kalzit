//! Every API route asked by everyone who can ask it (`src/routes/access_matrix.rs` holds who gets
//! which answer), against a server with one of everything in two organizations
//! (`route_world`):
//!
//! - every caller gets the status their row says, and a refused request changes nothing;
//! - an id of the other organization, or of the restricted folder, answers exactly like one that
//!   does not exist;
//! - no answer holds what its reader may not see: names, hosts, query texts, addresses, error
//!   texts and secrets, found by the words the world puts there.
//!
//! On SQLite: the world is put back after each request from a copy of the database file; what the
//! server keeps in memory besides its settings stays.
//!
//! Not asked here:
//!
//! - what a route does for those let in where the world answers with an error (AI is off, a report
//!   needs a mail server, nothing is managed by files, no team is led by a group);
//! - people whose rights come from a grant or from leading a team, a token with
//!   `rights:automate`, a server admin without a confirmed second factor
//!   (`server_admin_reach.rs`);
//! - in the restricted folder: snapshots, links, reports, annotations, grants, alert rules, notes
//!   and what is in the trash; ids of the other organization inside a longer body;
//! - routes outside `/api` (SCIM, SAML, the way back from a provider, `/metrics`).

mod common;
#[path = "../src/routes/access_matrix.rs"]
mod matrix;
mod route_world;

use axum::http::Method;
use matrix::{Caller, Row, rows};
use route_world::{Reply, UNKNOWN, World, holds, permissions, word};

/// The routes are shared out over this many tests, which run side by side.
const PARTS: usize = 4;

/// The rows of part `n`, each with its number in the table, from 1.
fn part(n: usize) -> impl Iterator<Item = (usize, Row)> {
    rows().into_iter().enumerate().filter(move |(i, _)| i % PARTS == n).map(|(i, row)| (i + 1, row))
}

/// Fails with every fault found, not only the first. Logs on GitHub are public and name only the
/// numbers of the rows; everywhere else, or with `KALZIT_MATRIX_DETAILS=1`, the faults are
/// written out.
fn verdict(what: &str, faults: Vec<(usize, String)>) {
    let details =
        std::env::var_os("GITHUB_ACTIONS").is_none() || std::env::var("KALZIT_MATRIX_DETAILS").is_ok_and(|v| v == "1");
    let mut lines: Vec<String> = if details {
        faults.iter().map(|(row, fault)| format!("row {row}: {fault}")).collect()
    } else {
        faults.iter().map(|(row, _)| format!("row {row} of the matrix")).collect()
    };
    lines.dedup();
    if !details {
        lines.push("run `cargo test --test access_matrix` on your own machine to see what differs".into());
    }
    assert!(faults.is_empty(), "{what}: {} faults\n{}", faults.len(), lines.join("\n"));
}

/// Who may see each word, as docs/api/access.md and the page of each area say.
fn may_see(row: &Row, caller: Caller, found: &str) -> bool {
    let holds = |permission: &str| holds(row, caller, permission);
    let reads_source = holds("datasources:read") || holds("datasources:query");
    let server = row.route.contains(" /admin/") && caller == Caller::ServerAdmin;
    match found {
        // A secret is written, never read.
        word::SECRET => false,
        word::FOREIGN => server || caller == Caller::Stranger,
        word::RESTRICTED => holds("folders:permissions") || server,
        word::PRIVATE => caller == Caller::Owner,
        word::EMAIL => holds("users:read") || server,
        word::HOST => holds("datasources:read"),
        word::SOURCE => reads_source || holds("audit:read") || server,
        // The caller's own query, of `/query` and `/query/stream`.
        word::FREE => holds("datasources:query"),
        // Readers of a dashboard see its queries, visitors of a link do not, and an alert rule
        // shows its query and what the data says to who reads or queries the source.
        word::QUERY if row.route.contains("/alerting/") => reads_source,
        word::QUERY => !row.route.contains(" /public/"),
        word::LABEL | word::ERROR => reads_source,
        word::CONTACT => holds("alerts:contacts"),
        _ => true,
    }
}

async fn every_caller_gets_the_answer_of_the_row(n: usize) {
    let mut w = World::new().await;
    let mut faults = Vec::new();
    for (number, row) in part(n) {
        let reads = row.route.starts_with("GET ");
        let status = |caller: Caller| row.expected(caller, |p| holds(&row, caller, p));
        // The refused ones first: together they must leave the world as it was.
        let (allowed, refused): (Vec<Caller>, Vec<Caller>) = row.callers().into_iter().partition(|c| status(*c) < 400);
        for (callers, refused) in [(refused, true), (allowed, false)] {
            for caller in callers {
                let expected = status(caller);
                let reply = w.ask(&row, caller, &Default::default()).await;
                let got = reply.status.as_u16();
                if got != expected {
                    let why = reason(&reply);
                    let fault = format!("{} as {caller:?}: {got} instead of {expected} ({why})", row.route);
                    faults.push((number, fault));
                }
                let told = reply.text.to_lowercase();
                for found in word::ALL {
                    if told.contains(&found.to_lowercase()) && !may_see(&row, caller, found) {
                        faults.push((number, format!("{} as {caller:?}: the answer holds {found}", row.route)));
                    }
                }
                if !reads && got < 400 {
                    w.restore().await;
                }
            }
            if refused && !reads {
                let changed = w.changed().await;
                if !changed.is_empty() {
                    faults.push((number, format!("{}: a refused request changed {changed:?}", row.route)));
                }
            }
        }
        w.restore().await;
    }
    w.finish().await;
    verdict("who gets which answer", faults);
}

fn reason(reply: &Reply) -> String {
    let error = &reply.body["error"];
    format!("{} {}", error["code"].as_str().unwrap_or("-"), error["reason"].as_str().unwrap_or("-"))
}

/// The names in a request that stand for a thing with an id of its own.
fn things(row: &Row) -> Vec<&'static str> {
    let mut names = Vec::new();
    for param in row.route.split('/').filter_map(|p| p.strip_prefix('{').and_then(|p| p.strip_suffix('}'))) {
        names.push(row.at.iter().find(|(p, _)| *p == param).map_or(param, |(_, name)| *name));
    }
    for text in [row.query, row.body] {
        names.extend(text.split('<').skip(1).filter_map(|rest| rest.split_once('>')).map(|(name, _)| name));
    }
    // The organization itself is every row's `Stranger`; the others are words, numbers and texts.
    const NOT_IDS: &[&str] = &[
        "orgId",
        "orgName",
        "unknown",
        "now",
        "tomorrow",
        "inTenDays",
        "nobody",
        "password",
        "version",
        "seq",
        "index",
        "x",
        "y",
        "z",
        "panelId",
        "graphPanel",
        "queryId",
        "variableName",
        "parameterName",
        "pluginId",
        "pageId",
        "storageKey",
        "settingKey",
        "networkRoute",
        "provisionedKind",
        "memberEmail",
        "freeEmail",
    ];
    names.sort_unstable();
    names.dedup();
    names.retain(|name| !NOT_IDS.contains(name));
    names
}

/// An answer without what differs from request to request, and without the id it repeats.
fn comparable(reply: &Reply, id: &str) -> String {
    let mut body = reply.body.clone();
    if let Some(error) = body["error"].as_object_mut() {
        error.remove("requestId");
    }
    let text = if body.is_null() { reply.text.clone() } else { body.to_string() };
    format!("{} {}", reply.status.as_u16(), text.replace(id, "<id>"))
}

async fn an_id_out_of_reach_answers_like_an_unknown_one(n: usize) {
    let mut w = World::new().await;
    let mut faults = Vec::new();
    let of_an_org = |row: &Row| row.route.contains("{orgId}") && !row.route.contains(" /admin/");
    for (number, row) in part(n).filter(|(_, row)| of_an_org(row)) {
        for name in things(&row) {
            let mut cases = Vec::new();
            if let Some(id) = w.foreign.get(name).filter(|id| Some(*id) != w.names.get(name)) {
                cases.push((Caller::Owner, id.clone(), "of the other organization"));
            }
            if let Some(id) = w.restricted.get(name) {
                cases.push((Caller::Viewer, id.clone(), "in the restricted folder"));
                cases.push((Caller::Editor, id.clone(), "in the restricted folder"));
            }
            for (caller, id, whose) in cases {
                // The bodies kept as a whole hold ids of their own; they are no id.
                if id.starts_with('{') {
                    continue;
                }
                let asked = |id: &str| [(name.to_string(), id.to_string())].into_iter().collect();
                let unknown = w.ask(&row, caller, &asked(UNKNOWN)).await;
                w.restore().await;
                let there = w.ask(&row, caller, &asked(&id)).await;
                w.restore().await;
                let (unknown, there) = (comparable(&unknown, UNKNOWN), comparable(&there, &id));
                if unknown != there {
                    let fault = format!(
                        "{} as {caller:?}: a {name} {whose} answers {there:.200}, an unknown one {unknown:.200}",
                        row.route
                    );
                    faults.push((number, fault));
                }
            }
        }
    }
    w.finish().await;
    verdict("ids out of reach", faults);
}

/// The matrix says nothing about a permission that does not exist.
#[test]
fn the_rows_name_real_permissions() {
    let known = permissions();
    for row in rows() {
        for need in row.needs() {
            for permission in &need.any {
                assert!(known.contains(permission), "{}: no permission is called {permission}", row.route);
            }
        }
        let (method, path) = row.route.split_once(' ').unwrap();
        assert!(method.parse::<Method>().is_ok() && path.starts_with('/'), "{}", row.route);
    }
}

macro_rules! in_parts {
    ($($flow:ident: $($name:ident = $n:expr),+;)+) => {
        $($(
            #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
            async fn $name() {
                $flow($n).await
            }
        )+)+
    };
}

in_parts! {
    every_caller_gets_the_answer_of_the_row:
        answers_part_1 = 0, answers_part_2 = 1, answers_part_3 = 2, answers_part_4 = 3;
    an_id_out_of_reach_answers_like_an_unknown_one:
        ids_part_1 = 0, ids_part_2 = 1, ids_part_3 = 2, ids_part_4 = 3;
}
