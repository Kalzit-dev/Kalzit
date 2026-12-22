# Data source tests: what is covered and the plan for 0.9 (2026-12-22)

Which behaviour of each data source is proven by a test today, what is missing, and in which order
to add it. An audit and a plan: no test, code or workflow changed with it. Read on `main` at
`ebe316015`; it builds on the test audit before 0.8.9 (`docs/quality/tests/audit-089.md`, #756),
whose ids (TP, TR, TF, A) are used here. Suspected security problems do not belong in this public
file; they go to the owner directly.

## Summary

- **29 kinds are built in** (`server/src/datasources/registry.rs`). 23 of them meet a real server
  or real files in a test: 20 a server in the full run, TigerGraph a server at night, SQLite and
  files on disk in every gate. BigQuery, Snowflake and Databricks run on recorded answers, HTTP JSON,
  Jira and Zabbix on hand-written fakes.
- **The gate starts no database.** It runs the unit tests and fake servers only. An error in how
  Kalzit talks to a real server appears after the merge.
- **The happy path and the read-only rules are well covered; the bad day is not.** Refusal of
  writes is tested for every kind that has a query language. Against a real server nobody tests
  a connection that breaks in the middle of an answer, a server certificate (except TigerGraph),
  a server in another time zone, an empty result or the size limit.
- **One version per server.** The guide promises more: InfluxDB 1.x, ArangoDB 3.11, TigerGraph
  3.10, Mimir, Thanos, VictoriaMetrics, TimescaleDB, Valkey and carbonapi are named and never tested.
  The tested MongoDB 8.2 has been out of support since July 2026.
- **Weakest: Graphite, Couchbase, Loki, Gremlin, Prometheus (real part), Zabbix (no real server),
  Oracle (no TLS, no limits).** Strongest: SQLite, files, MongoDB, Neo4j, TigerGraph.
- **One fault found by reading:** PostgreSQL dates of `infinity` and long MySQL `TIME` values are not
  shown correctly (DS-8). No test has such a value.
- **Consumers are tested with SQLite almost only.** No alert rule, public link, snapshot or report
  test uses a network source, and none uses a source that answers `trace`.
- **The plan:** one contract suite that every kind must pass, with a guard that fails when a new
  kind has no adapter; then one small PR per group. All new tests against real servers together
  take a few minutes, because building is the cost and not testing: the three data source jobs
  compile for 38 minutes to run 83 seconds of tests. The contract suite lives in the library's test binary,
  so those jobs need to build one binary instead of all of them, which pays for the additions.

## How this was read

Every cell comes from reading test code and workflow files; times come from the full run
50907105889 (21 December 2026). Nothing was run for this audit. A test "with a real server" counts
as real only where a workflow sets its address: the jobs `datasources`, `datasources-sql-kv` and
`datasources-more` of `ci.yml` set `KALZIT_TEST_REQUIRE_DATABASES=1`, so a missing server fails
there. Everywhere else such a test returns early and counts as passed (DS-3).

## Matrix

| Mark | Meaning |
|---|---|
| **F** | real server, full run (Linux only) |
| **N** | real server, nightly |
| **G** | fake server, recorded answer or real file, in every gate (Windows and Linux) |
| **E** | fake or recorded, in the full run only |
| s | only the code shared by several kinds is tested, with another kind |
| - | no test found |
| n/a | does not apply |

Lower case letters in brackets point to the notes below a table. "Part" means that some, not all, of
the row is covered.

### Which server

| Kind | Tested with | Named in the guide, not tested |
|---|---|---|
| postgres | F postgres:17 | TimescaleDB, every other version |
| mysql | F mysql:8.4, mariadb:11.4 | other versions |
| mssql | F mssql/server:2022-latest (floating tag) | other versions |
| sqlite | G files on both systems | - |
| clickhouse, clickhouse_native | F clickhouse 25.8 | other versions |
| oracle | F gvenzl/oracle-free:23-slim | other versions |
| bigquery, snowflake, databricks | G and E recorded; the nightly has no credentials and tests nothing (TR-5) | the real services |
| prometheus | F prom/prometheus v3.5.0, without scraped data | Mimir, Thanos, VictoriaMetrics |
| influxdb | F influxdb:2.7, influxdb:3-core (floating tag, no sign-in) | 1.x |
| loki | F grafana/loki 3.5.0 | tenants |
| tempo | F tempo 2.8.1 | tenants |
| jaeger | F all-in-one 1.70.0, jaeger 2.8.0 | - |
| elasticsearch | F elasticsearch 9.5.5 (plain HTTP), opensearch 3.9.0 (security off) | 8.x, OpenSearch 2.x |
| file | G files on both systems | - |
| http_json | G fake | n/a |
| mongodb | F mongo:8.2, standalone; G fake | replica set, sharded cluster, `mongodb+srv` |
| neo4j | F neo4j 2026.10.0 community with GDS | 5.x |
| memgraph | F memgraph-mage 3.14.0, no sign-in | sign-in |
| tigergraph | N 4.2.5; G fake | 3.10+ (fake only) |
| graphite | F graphite-statsd 1.1.10-5 | carbonapi |
| redis | F redis:8.2 | Valkey, 6 and 7, cluster |
| arangodb | F arangodb 3.12.4 | 3.11 |
| gremlin | F gremlin-server 3.7.3, no sign-in | JanusGraph and others (not promised) |
| couchbase | F community 7.6.2 | - |
| jira | G fake only (a real one cannot run in CI) | Cloud and Data Center themselves |
| zabbix | G fake only, although images exist | 6.4 and later |

### Connection, sign-in and TLS

| Kind | Connection test | Wrong password | Unreachable | Own CA | Wrong certificate, skip option | Refused targets (metadata, own data) |
|---|---|---|---|---|---|---|
| postgres | F | F | s | - | G handshake (a) | G, F (own database) |
| mysql | F | F | s | - | s | s |
| mssql | F | F | s | - | - (b) | s |
| sqlite | G | n/a | n/a | n/a | n/a | G |
| clickhouse | F | G (code only) | s | s | s | s |
| clickhouse_native | F | G (code only) | s | - | G handshake | s |
| oracle | F | G (code only) | - | - | - | s |
| bigquery | G | G | - | n/a | - | - |
| snowflake | G | G | - | n/a | - | - |
| databricks | G | G | - | n/a | - | - |
| prometheus | G, F | - | s | G | G | G |
| influxdb | F | - | s | s | s | s |
| loki | F | - | s | s | s | s |
| tempo | F | - | s | s | s | s |
| jaeger | F | - | s | s | s | s |
| elasticsearch | G, F | - | s | s | s | s, G (redirect) |
| file | G | n/a | G (missing) | n/a | n/a | G (allowed folders) |
| http_json | G | - | s | s | s | G |
| mongodb | G, F | F | G | - | - | G |
| neo4j | F | F | G | - | - | G |
| memgraph | F | - | G | - | - | s |
| tigergraph | G, N | G | - | N | N (part) | s |
| graphite | G, F | - | s | s | s | s |
| redis | G, F | G | - | - | - | s |
| arangodb | G, F | - | s | s | s | s, G (redirect) |
| gremlin | G, F | G | - | - | - | - |
| couchbase | G, F | - | s | s | s | s |
| jira | G | G | s | s | G | G |
| zabbix | G | G | s | G | G | G |

(a) Handshake against a fake TLS listener, without a session after it. (b) The certificate check is
switched off in every test of this kind, so checking one is never exercised.

### Schema, variables, time and values

| Kind | Schema | Variables and macros | Time zone other than UTC | Types | NULL | NaN, infinity | Exact big numbers | Binary | Nested | Unicode |
|---|---|---|---|---|---|---|---|---|---|---|
| postgres | F (exists) | G, F | - | F part (c) | F | F (numeric only) | F | - | F (jsonb) | F |
| mysql | - | G only | - | F part (d) | - | - | F | - | - | F |
| mssql | F (exists) | G only | - | F part | G | G | G | G | n/a | F |
| sqlite | G | G | G (text times) | G | G | G | G | G | n/a | G |
| clickhouse | F | G, F | G | G, F | G | - | G | - | G | G |
| clickhouse_native | F | G, F | - | G, F | G | - | G | G | G | G, F |
| oracle | F | G, F | - | G, F part | - | - | G | G | - | - |
| bigquery | G | G | - | G | G | G | G | G | G | - |
| snowflake | G | G | - | G | G | - | G | - | - | - |
| databricks | G | G | - | G | G | - | G | - | - | - |
| prometheus | G | G | n/a | G | n/a | G | n/a | n/a | n/a | G |
| influxdb | F | G, F | - | G, F | - | - | - | n/a | n/a | - |
| loki | F | G, F | n/a | G, F | n/a | - | n/a | n/a | - | - |
| tempo, jaeger | F | G | n/a | G, F | - | n/a | - | - | G | - |
| elasticsearch | G, F | G | - | G, F | - | - | - | n/a | - | - |
| file | G | n/a | - | G | G | - | G | G | G | G |
| http_json | n/a | G | n/a | G | G | n/a | - | n/a | G | - |
| mongodb | G, F | G | - | G, F | F | G | F | F | F | F |
| neo4j, memgraph | F | G, F | G (native types) | G, F | G | - | G | G | G | G |
| tigergraph | G, N | G | - | G, N | - | - | - | n/a | G | - |
| graphite | G, F | G | - | G | G | - | n/a | n/a | n/a | - |
| redis | G, F | G, F | n/a | G, F | F | G | - | F | G, F | F |
| arangodb | G, F | G | - | G, F | - | - | - | n/a | F | - |
| gremlin | G, F | G | - | G | - | G | G | - | G | - |
| couchbase | G, F | G | - | F part | - | n/a | - | n/a | F | - |
| jira | G | G | G | G | G | n/a | - | n/a | n/a | - |
| zabbix | - | G | - | G | - | - | G | n/a | n/a | - |

(c) Not: bytea, arrays, ranges, enums, intervals, `infinity` in dates. (d) Not: blobs, unsigned,
BIT, YEAR, TIME, JSON, zero dates.

### Limits, failures, read-only and use

| Kind | Row limit | Size limit | Time limit | Cancel | Break mid-answer | Pool full | Writes refused by the check | Writes refused by the server | Shape kept | Editor in a browser |
|---|---|---|---|---|---|---|---|---|---|---|
| postgres | F | s | - | - | - (e) | s | G | F | frame F | - |
| mysql | F | s | - | - | - | s | G | F | frame F | - |
| mssql | - | s | F | - | - | F | G | F (rolled back) | frame F | - |
| sqlite | G | G | G | G | n/a | G | G | G | frame G | yes |
| clickhouse | G (part) | s | - | G (setting sent) | - | n/a | G | F | frame F | - |
| clickhouse_native | F | - | G (named) | - | - | s | G | F | frame F | - |
| oracle | - | G (fetch size) | - | - | - | s | G | F | frame F | - |
| bigquery | G | - | - | G | - | n/a | G | G (dry run) | frame G | - |
| snowflake | G | - | - | G | - | n/a | G | - | frame G | - |
| databricks | - | - | - | G | - | n/a | G | - | frame G | - |
| prometheus | s | s | - | - | - | n/a | n/a | n/a | frame G, F | - |
| influxdb | - | s | - | - | - | n/a | G | F | frame G, F | - |
| loki | G (limit only) | s | - | - | - | n/a | G (paths) | n/a | documents, frame F | yes |
| tempo, jaeger | G | G | - | - | - | n/a | G (paths) | n/a | trace, frame F | yes (tempo) |
| elasticsearch | G | s | - | - | - | n/a | G | F (part) | documents, frame F | yes |
| file | G | G | G | G | n/a | n/a | n/a | n/a | frame, documents G | yes |
| http_json | G (part) | s | - | - | - | n/a | n/a | n/a | documents G | yes |
| mongodb | G, F | G | F | F | - | - | G | F | documents F | yes |
| neo4j, memgraph | G | s | G (part) | G | G | s | G | F | graph, frame F | yes |
| tigergraph | - | - | - | - | - | n/a | G | N | graph G, N | yes |
| graphite | - | s | - | - | - | n/a | n/a | n/a | frame G, F | - |
| redis | G | G | - | - | - | s | G | F | frame, documents F | - |
| arangodb | G | s | G | G | - | n/a | G | F | graph, documents F | - |
| gremlin | G | G | - | - | - | - | G | F | graph, documents F | - |
| couchbase | - | s | - | - | - | n/a | G | F | documents F | - |
| jira | G | s | G | - | - | n/a | n/a (reads only) | n/a | frame, graph G | - |
| zabbix | - | s | G | - | - | n/a | G | n/a | frame G | - |

(e) Connections that die while idle are covered (F), and one that dies at the start of the
transaction (G). Not covered is a break after the first rows.

**Secrets.** Never returned by the API, and removed from errors in every form: G, for the shared
code (`datasources/mod.rs`, `api_tests.rs`). With the source's own error texts: postgres, mysql and
mssql (F), zabbix, tigergraph, arangodb and http_json (G). For the other kinds only the shared part is
proven. Logs are covered for tests of a connection only.

**An empty result** has a test for sqlite, zabbix and jira (G). For all others none was found.

**Alerts, public links, snapshots, reports.** The integration tests of these use SQLite and one
file source; Jira appears as a contact point, Neo4j and TigerGraph in analyses and explorations.
The reduce step for alerts has unit tests for `frame`, `documents` and `graph`. No end-to-end test
runs a rule, a public link, a snapshot or a report on `trace`, and none on a network source.

## Findings

Severity: high = a fault here reaches people unnoticed and is likely or serious; medium = a real
gap with some other protection; low = tidy up. Effort: S up to about 200 changed lines, M up to
600, L up to 1,200. All are open; the last column names the PR of the plan below.

| Id | Finding | Severity | Effort | Fix | Status |
|---|---|---|---|---|---|
| DS-1 | Nothing forces a new kind to be tested. The registry test only compares names; each kind has its own idea of what to test. | high | L | Contract suite with a guard | open, P1 |
| DS-2 | A connection that breaks after the first rows is tested with a fake for Neo4j and Memgraph only. A cut answer that looks complete would show wrong numbers. | high | M | Fault proxy: cut, stall, half-close, garbage; the answer must be an error, never a short result | open, P3 |
| DS-3 | Tests with real servers return early and pass when the address is missing. Only the CI jobs with `KALZIT_TEST_REQUIRE_DATABASES=1` notice. | medium | S | Real cases are `#[ignore]` with a reason and the jobs run them by name, so a run says "ignored" and not "ok" | open, P1 |
| DS-4 | TLS with a real session is tested for the HTTP client (Prometheus, Jira, Zabbix) and at night for TigerGraph. PostgreSQL and ClickHouse native stop after the handshake; MySQL, SQL Server, Oracle, MongoDB, Neo4j, Memgraph, Redis and Gremlin have none. | high | L | TLS proxy with a CA made in the test: right CA, wrong CA, wrong name, expired, skip option | open, P3 |
| DS-5 | One server version per kind; versions the guide names are never tested (table above). | high | M | Oldest and newest supported version, weekly | open, P9 |
| DS-6 | MongoDB 8.2 in CI ended support on 31 July 2026. | medium | S | 7.0 and 9.0 in the version run, 8.0 in the full run | open, P7 |
| DS-7 | `mssql/server:2022-latest` and `influxdb:3-core` are floating tags: a run can change without a commit. | medium | S | Pin tag and digest | open, P2 |
| DS-8 | Values the driver cannot represent. A MySQL `TIME` that is negative or over 24 hours (every `TIMEDIFF` over a day) becomes an empty cell without a notice (`mysql.rs`, `decode`); the driver documents that it refuses such values. A PostgreSQL `date` or `timestamp` of `infinity`, common in "valid until" columns, is not read correctly either. Read in the code, not run. | high | S | Test first; `infinity` shown as such or empty with a notice; `TIME` as text; a notice for every value that cannot be read | open, best before 0.8.9, else P4 |
| DS-9 | The checker for the ten SQL dialects (`sql.rs`) has many examples but no generated tests; so have AQL, SQL++, Gremlin, Redis, JQL and the Elasticsearch script check. Bolt, Cypher, GSQL, InfluxDB, MongoDB, Prometheus and CSV have them. | high | M | Property tests: no panic, one statement in and one out, text in quotes stays text, variables stay values | open, P2 |
| DS-10 | Nobody knows whether the tests of the query checks would notice a removed rule. | high | M | Mutation run on the checks and target rules, weekly | open, P2 |
| DS-11 | Lists of refused functions and commands are not compared with what the server offers. A new server version brings new functions. | medium | M | Ask the server for its own list and fail on an entry nobody has classified | open, P9 |
| DS-12 | Time limit and cancel on a real server: only SQL Server (limit) and MongoDB (both). For the others nobody checks that the server stops working. | high | M | Contract cases that look at the server's list of running queries | open, P4 to P7 |
| DS-13 | No real server, session or column in another time zone than UTC. | medium | M | Servers of the full run start in `Europe/Berlin`; one case across a clock change | open, P4 |
| DS-14 | Wrong login has no test for Prometheus, InfluxDB, Loki, Tempo, Jaeger, Elasticsearch, HTTP JSON, Memgraph, Graphite, ArangoDB and Couchbase. | medium | M | Contract case; a real server where it has a login | open, P1, P5 to P7 |
| DS-15 | Prometheus is asked `vector(1)` and `time()` only. Counters, histograms, staleness, labels and long ranges never meet a real server. | medium | S | Load a fixed block of samples (`promtool tsdb create-blocks-from openmetrics`) | open, P5 |
| DS-16 | Graphite: four unit tests and one happy path. No login, limit, time limit, gap or error test. | medium | M | Adapter plus own cases | open, P5 |
| DS-17 | Couchbase: smallest set of fakes; no row limit, time limit, empty or large value. | medium | M | as above | open, P7 |
| DS-18 | Loki: no login, tenant, truncation or empty case. | medium | M | as above | open, P5 |
| DS-19 | Gremlin: no TLS, login only as a fake, no time limit or cancel; one real test on a fixed small graph. | medium | M | as above; second server with a login | open, P7 |
| DS-20 | Zabbix and Jira run on fakes written by hand. If the fake is wrong, the test is wrong the same way. Zabbix has official images. | medium | M | Zabbix in the full run; Jira: recorded answers from the vendor's published examples | open, P8 |
| DS-21 | Recorded answers of the warehouses carry no date and nothing notices when the service changes. The nightly is green without testing. | medium | M | Date and origin in each file; schema check of the recording; nightly ends "nothing tested" without credentials (TR-5) | open, P8 |
| DS-22 | Snowflake and Databricks: refused targets, NaN, binary and size limit untested; Databricks also the row limit. | medium | S | Contract cases on recordings | open, P8 |
| DS-23 | `warehouses.rs`, `network_profiles.rs` and `datasource_purge.rs` need no database, but the gate leaves them out. | medium | S | Add them to the gate, or move them into the contract suite | open, P1 |
| DS-24 | MongoDB change streams are never tested where they exist: CI runs a standalone server, and the test then only checks that they are absent. | medium | S | Single-node replica set | open, P7 |
| DS-25 | Alerts, public links, snapshots and reports are tested with SQLite only; `trace` never. | high | M | One matrix over the four shapes | open, P10 |
| DS-26 | No browser test types into the editor of 19 kinds: postgres, mysql, mssql, clickhouse (both), oracle, bigquery, snowflake, databricks, prometheus, influxdb, jaeger, graphite, redis, arangodb, gremlin, couchbase, jira and zabbix. The SQL ones share the editor that SQLite tests use; the others have unit tests at most. | medium | M | One table-driven test: form, editor, answer, error | open, P11 |
| DS-27 | An empty result, and exactly the row limit, are untested for most kinds. Off-by-one errors in the truncation note hide here. | medium | S | Contract cases: 0, limit - 1, limit, limit + 1 rows | open, P1 |
| DS-28 | No test runs for longer than minutes. Leaked connections, cursors or memory stay unseen. | medium | M | Soak run, weekly | open, P12 |
| DS-29 | Three nearly equal harnesses (`datasources.rs`, `datasources_sql_kv.rs`, `source_harness/mod.rs`), and own variants in `warehouses.rs`, `mongodb.rs` and `tigergraph_real.rs`. | low | M | One harness | open, P1 |
| DS-30 | The data source jobs compile for 38 minutes to test for 83 seconds (TP-5). | medium | S | Build the library's test binary only | open, P1 |
| DS-31 | The TigerGraph nightly failed once in its last eight runs (18 December). The cause was not looked at here. | low | S | Read the log, fix the cause | open, P7 |

## Compared with industry practice

"Worth it" is judged for this project: self-hosted, small team, CI under pressure.

| Practice | Kalzit has | Missing | Worth it here |
|---|---|---|---|
| One contract every connector must pass | A common trait, shared checks for forms and secrets | The suite itself (DS-1) | Yes, first |
| Oldest and newest supported version | One version each | DS-5 | Yes, weekly. Support ends: PostgreSQL 15 is the oldest supported [1], MariaDB 10.11 [2], SQL Server 2017 in extended support until 2027 [3], MongoDB 7.0 [4], Elasticsearch 8.x [5] |
| Property-based tests | Seven parsers with `proptest`, in the gate | DS-9 | Yes, cheap and fast |
| Coverage-guided fuzzing (`cargo-fuzz`) | None | Fuzz targets for the wire readers | Later. The same generators first; a nightly fuzz job only for code that reads bytes from a server (Bolt, RESP, ClickHouse blocks, GraphSON) |
| Fault injection | Fakes that close idle connections | DS-2 | Yes. A small proxy inside the tests, no extra program |
| Load and soak | Benchmarks for graphs; none for sources | DS-28 | Weekly, one run for all kinds, limits on connections and memory and not on time |
| Mutation testing | None | DS-10 | Only on the checks and target rules. `cargo-mutants` can also test just the changed lines, which its handbook calls no substitute for a full run [6] |
| Line coverage | None | A report | As information once a month, no threshold. The matrix above says more |
| API schema checks | `docs/api/*.md` by hand; route list test | No machine-readable schema | Not in 0.9: it means describing the whole API first |
| Dependency scanning | `cargo audit` and `npm audit` nightly and on lock file changes, Dependabot | License rules | Yes, enough |
| Secret and code scanning | Nothing in the workflows | GitHub's own scanning, free for public repositories [7] | Yes, a setting and no run time. Check the repository settings after the move to the new organization |
| OWASP ASVS 5.0 [8] | The rules exist in tests, not as a list | A checklist with test names | Yes, V1 (injection 1.2.4, server-side requests 1.3.6, spreadsheet formulas 1.2.10) for the sources |
| OWASP API Security Top 10 2023 [9] | see below | see below | Yes, as the list below |
| WCAG 2.2 AA [10] | axe over the pages, touch target and focus rules | The connection forms and editors of most kinds (DS-26) | Yes, axe in P11 |

OWASP API Top 10, seen from the data sources:

| Risk | Tests today | Gap |
|---|---|---|
| API1 object level authorization | `roles_and_organizations_are_enforced`, `dashboards_the_caller_cannot_read_do_not_exist`, grants | none found |
| API2 authentication | API tokens, revoked sessions | none found |
| API3 object property level authorization | secrets never returned, error texts only for who may read the source, `access_matches_what_the_routes_allow` | per kind: own error texts |
| API4 resource consumption | row, size and time limits, rate limit on connection tests | DS-12, DS-27, DS-28 |
| API5 function level authorization | `testing_unsaved_settings_needs_datasources_write` and others | a member whose role is too weak, over all routes (audit-089) |
| API6 sensitive business flows | n/a for sources | - |
| API7 server-side request forgery | target rules, redirects, `every_url_setting_is_prechecked` (TigerGraph only) | the same check over every address field of every kind: contract case |
| API8 misconfiguration | TLS options, audit entry when the check is off | DS-4 |
| API9 inventory | registry test, route list | DS-5 |
| API10 unsafe use of other APIs | hostile answers for ClickHouse native, Redis, Gremlin, CSV; redirects | DS-2, DS-9 |

## The contract suite

**Where.** A module `server/src/datasources/contract/`, compiled for tests only, inside the library's
test binary. Three reasons: the fake servers are private to the library, the gate already builds and
runs this binary on both systems, and the data source jobs then need one binary instead of all.
The real run uses the same cases with another address, as Oracle and ClickHouse native do today
(`cargo test --lib -- datasources::oracle`).

**An adapter per kind**, about 100 lines:

```rust
trait Adapter {
    fn kind(&self) -> &'static str;
    /// A fake in the gate, a real server where the environment names one.
    async fn start(&self, mode: Mode) -> Option<Endpoint>;
    fn settings(&self, at: &Endpoint, change: Change) -> (Value, Value); // settings, secrets
    fn query(&self, what: Probe) -> Case<Value>; // Rows(n), Values, Slow, Write(i), Variable(text)
    fn running(&self, at: &Endpoint) -> Case<Vec<String>>; // the server's own list of queries
}
enum Case<T> { Run(T), NotApplicable(&'static str) }
```

`NotApplicable` needs a reason, and the suite prints all of them as a table. That table replaces the
matrix in this file, so it cannot go stale.

**The cases**

| Id | Case | Passes when |
|---|---|---|
| C1 | Connection test | connected, with product and version |
| C2 | Wrong login | reason `source.auth_failed`, no secret in answer, audit or log |
| C3 | Unreachable, name unknown, silent port | the right reason within the connect limit |
| C4 | Every address field points to a metadata address or Kalzit's own data | refused before a byte is sent |
| C5 | TLS: own CA, unknown CA, wrong name, expired, skip option | only the right ones connect; the reason names the certificate |
| C6 | 0, limit - 1, limit, limit + 1 rows | exact counts, note only in the last case |
| C7 | Answer above the size limit | cut with a note or refused, memory bounded |
| C8 | Values: NULL, NaN, infinity, 2^53 + 1, 38-digit decimal, bytes, nested, German, emoji, right-to-left | exactly these, or a notice; never a silent change |
| C9 | Time range edges, `Europe/Berlin`, the hour that exists twice | half-open or closed range as documented, UTC in the answer |
| C10 | Variables with quotes, comment marks, line breaks, all wildcards of the language | arrive as values |
| C11 | Slow query | ends at the limit; the server's list no longer shows it |
| C12 | Request dropped | the same |
| C13 | Connection cut after n bytes, stalled, half-closed, garbage | an error in time; the next query works |
| C14 | More queries than connections | all answer |
| C15 | Each way to write the kind lists | refused by the check; and with the check switched off in the test, by the server |
| C16 | Shape | the kind's `shapes()`, unchanged |
| C17 | Schema | known table with its columns or labels |

**The guard.** `every_built_in_kind_has_an_adapter` walks `KindRegistry::built_in()` and fails with
the name of the missing kind. A second test fails when a case has neither run nor given its reason.
Plugin kinds get the same suite later through the SDK (0.9.x, not planned here).

**Rules.** No fixed waits: slow and broken servers are driven by signals. Limits are compared with
the test clock or the order of events, not with real time (TR-9). No retry, no skip. Every image is
pinned by digest; after it is pulled nothing needs the internet. Certificates are made in the test.

## Plan

In this order; P1 first, then P2 and P3, the others can run side by side in pairs. Each PR first
shows its new tests failing where they find a fault, and fixes it in the same PR when it is small.
Added times are estimates; each PR measures its own.

| PR | Content | Findings | Effort | Runs in | Added time (estimate) |
|---|---|---|---|---|---|
| P1 | Contract suite, guard, cases C1, C2, C4, C6, C16, C17; adapters for sqlite, file, http_json, postgres, prometheus; the others listed as "adapter follows in P4 to P8", a list that may only shrink. Data source jobs build one binary | DS-1, 3, 23, 27, 29, 30 | L, two PRs | gate, full | gate +20 s; full: about -35 runner minutes (TP-5) |
| P2 | Property tests for `sql.rs`, AQL, SQL++, Gremlin, Redis, JQL, Elasticsearch; weekly mutation run on the checks and `targets.rs`; image pins | DS-7, 9, 10 | M, two PRs | gate; weekly | gate +30 s; weekly 1 to 2 h, own job |
| P3 | Fault and TLS proxies, cases C3, C5, C7, C13 with fakes for all kinds that have an adapter | DS-2, 4 | L, two PRs | gate, full | gate +30 s |
| P4 | SQL group: postgres, mysql, mariadb, mssql, oracle, both clickhouse; C8 to C15, servers in `Europe/Berlin` | DS-8, 12, 13 | L, three PRs | full | +60 to 90 s |
| P5 | Metrics and logs: prometheus, influxdb, loki, graphite | DS-14, 15, 16, 18 | M | full | +40 s |
| P6 | Search and traces: elasticsearch, opensearch, tempo, jaeger; Elasticsearch with TLS and a read-only role | DS-12, 14 | M | full | +40 s |
| P7 | Documents, graphs, keys: mongodb (replica set), neo4j, memgraph (with login), tigergraph, arangodb, gremlin, couchbase, redis | DS-6, 12, 14, 17, 19, 24, 31 | L, three PRs | full, nightly | +90 s |
| P8 | Zabbix with a real server; Jira and warehouses on dated recordings, all contract cases on them | DS-20, 21, 22 | M, two PRs | full, gate, nightly | full +90 s (server start), gate +10 s |
| P9 | Version run: oldest and newest per kind, plus InfluxDB 1.x, Valkey, TimescaleDB, VictoriaMetrics, carbonapi; list of server functions against the checks | DS-5, 11 | M | weekly | 45 to 60 min, own workflow |
| P10 | Four shapes through alerts, public links, snapshots, reports | DS-25 | M | gate (fakes) | gate +20 s |
| P11 | One browser test per kind: form, editor, answer, error, axe | DS-26 | M | full; 3 kinds in the gate | full +3 min, gate +15 s |
| P12 | Soak: one hour, all fakes and five real servers; connections, open files and memory return to the start | DS-28 | M | weekly | 75 min, own workflow |

### What it costs

- **Gate:** about two minutes more per system (sum of the estimates above).
- **Full run:** about 6 to 7 runner minutes of tests and server start, 3 more in the browser, against
  about 35 saved by P1. The data source jobs run beside the slowest job, so the length of the run
  (123 to 129 minutes) does not grow because of them. The browser part does: P11 comes after the
  e2e speed-up (TP-2, TP-3).
- **Weekly:** P2, P9 and P12 in their own workflows on Sunday, never in the way of a gate.
- **Cache:** 11.2 GB of the 10 GB limit are used (TP-4). Nothing here saves a cache: the jobs read the
  cache `server` as today, the weekly runs build from scratch. Images are pulled, not cached.
- **Dependencies:** none for P1; `proptest` and the TLS libraries are there already. `cargo-mutants`
  is installed in the weekly job only.

### Before 0.8.9

DS-8 only: the fix is small, it needs no new harness, and PostgreSQL tables with `infinity` are
common. Everything else here can wait for 0.9.
The items of list A in `audit-089.md` stay as they are.

### Decided against

- Real warehouses as a condition for a merge: needs accounts and the internet.
- Databases in the gate: starting them takes 2 to 3 minutes and works on Linux only. The fakes run
  the same cases, and the full run shows whether the fake was right.
- A limit for line coverage: it rewards tests without checks.

## Not checked

- Nothing was run. DS-8 and every "-" are from reading; a test under an
  unusual name may be missed.
- The refusal lists were not compared with the manuals of all servers.
- Support dates of Oracle, ClickHouse, Neo4j, Memgraph, Redis, InfluxDB, Loki, Tempo, Jaeger, ArangoDB,
  Couchbase and Zabbix; P9 looks them up before it picks versions.
- Whether each fake answers like its server. That is what the shared cases will show.
- WCAG was compared at the level of the existing rules, not criterion by criterion; the same for
  ASVS outside V1.

## Sources

1. PostgreSQL versioning policy: https://www.postgresql.org/support/versioning/
2. MariaDB maintenance: https://mariadb.org/about/
3. SQL Server lifecycle dates: https://learn.microsoft.com/en-us/sql/sql-server/end-of-support/sql-server-end-of-support-overview
4. MongoDB lifecycle: https://www.mongodb.com/legal/support-policy/lifecycles
5. Elastic end of life: https://www.elastic.co/support/eol
6. cargo-mutants, changed lines: https://mutants.rs/in-diff.html
7. GitHub secret scanning: https://docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning
8. OWASP ASVS 5.0.0, V1: https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x10-V1-Encoding-and-Sanitization.md
9. OWASP API Security Top 10 2023: https://api-security.owasp.org/editions/2023/en/0x11-t10
10. WCAG 2.2: https://www.w3.org/TR/WCAG22/
