# Eigener Telemetrie-Speicher für Kalzit: Entscheidungsgrundlage und Entscheidungen

Stand: 19.12.2026. Anlass: Frage des Inhabers nach der Marktanalyse vom 19.12.2026 ("Kalzit
speichert keine Telemetrie selbst, es liest nur. Kommt das bei uns auch noch?"), Antwort im Menü:
"Eigener Speicher prüfen". Dieser Bericht war die Grundlage für die Entscheidung; die
Entscheidungen des Inhabers vom 19.12.2026 stehen in Abschnitt 0. Er ist noch kein Board.

Grundlage für Kalzit: `CLAUDE.md`, `docs/PLAN.md` (Abschnitte 1, 3, 12), der Code auf `main`
(e4603582a). Grundlage für den Markt: Herstellerdokumentation, GitHub-Repositories und
Release-Seiten (Quellen in Abschnitt 10, alle am 19.12.2026 abgerufen). Lizenzen und
Windows-Artefakte stammen aus der GitHub-API (`repos/<repo>` und `releases/latest`) vom selben Tag.

Kennzeichnung: Aussagen über andere Produkte stützen sich auf die verlinkten Quellen. **(ungeprüft)**
heißt: allgemeines Produktwissen, für diesen Bericht nicht an einer Quelle geprüft.
**Einschätzung** heißt: eigene Bewertung, keine Tatsache. Alle Aufwände in Personenmonaten (PM)
sind Einschätzungen für einen erfahrenen Entwickler, einschließlich Tests auf Windows und Linux,
Doku und Review, ohne Board-Zeit.

---

## 0. Entscheidungen (19.12.2026)

Der Inhaber hat am 19.12.2026 über die Vorlage in Abschnitt 9 entschieden. Wo die Entscheidung
von der Empfehlung abweicht, ist das vermerkt; Abschnitt 7 (Phasen) ist danach angepasst.

| Nr. | Entscheidung | Gegenüber der Empfehlung |
|---|---|---|
| D1 | Mitgelieferter Speicher aus Fremd-Programmen, aus per Standard, keine eigene Engine, auf Windows, Linux **und** Docker. Unter Windows und Linux startet und überwacht Kalzit die Programme selbst. In Docker ist der Standard ein Compose-Aufbau mit den offiziellen Victoria-Containern neben `deploy/docker/compose.*.yaml`; zusätzlich gibt es eine Ein-Container-Variante, in der die Programme im Kalzit-Image liegen und von Kalzit überwacht werden. | wie empfohlen, um Docker erweitert |
| D2 | VictoriaMetrics, VictoriaLogs, VictoriaTraces | wie empfohlen |
| D3 | Phase 0 in 0.10 (verschoben von 0.9.x am 22.12.2026): VictoriaLogs und VictoriaTraces als lesende Quellen | wie empfohlen |
| D4 | Alle drei Signale gleichzeitig: Metriken, Logs, Traces | **abweichend** (Empfehlung war Traces und Logs zuerst) |
| D5 | Phasen 1 und 2 als Teil von M11, neben dem eingebauten Datei-Speicher; kein M12 | **abweichend** (Empfehlung war M12) |
| D6 | Strukturierte OTel-Logs als `documents`, reine Textzeilen als `frame`, Umwandlung als sichtbarer Schritt | wie empfohlen |
| D7 | Verschlüsselung im Ruhezustand nur in der Doku (Plattenverschlüsselung); kein Hinweis in Verwaltung. Eingangs-Token bleiben im verschlüsselten Geheimnisspeicher. | **abweichend** (Empfehlung war zusätzlich ein Hinweis in Verwaltung) |
| D8 | Nicht gefragt, offen. Empfehlung bleibt: nicht jetzt, nur bei Nachfrage. | offen |

Die Entscheidung "kein eigenes Datenbanksystem" (M11) bleibt wahr: Kalzit liefert unveränderte
Fremd-Programme mit und baut keine Speicher-Engine.

**Antwort auf die Frage des Inhabers "mitgeliefert auch auf Linux/Docker möglich?": ja.** Stand
19.12.2026 (GitHub-API und Docker-Hub-API, am selben Tag abgefragt):

| Programm | Letzte Version | Linux-Binärdateien (GitHub-Release) | Offizielles Container-Image (Docker Hub) | Lizenz |
|---|---|---|---|---|
| VictoriaMetrics | v1.158.0 (07.12.2026) | `linux-amd64`, `linux-arm64` [V1] | `victoriametrics/victoria-metrics:v1.158.0`; amd64, arm64, arm/v7, 386, ppc64le [V6] | Apache-2.0 [V1] |
| VictoriaLogs | v1.56.0 (11.12.2026) | `linux-amd64`, `linux-arm64` [V2] | `victoriametrics/victoria-logs:v1.56.0`; amd64, arm64, arm/v7, ppc64le [V6] | Apache-2.0 [V2] |
| VictoriaTraces | v0.13.0 (05.11.2026) | `linux-amd64`, `linux-arm64` [V3] | `victoriametrics/victoria-traces:v0.13.0`; amd64, arm64, arm/v7, ppc64le [V6] | Apache-2.0 [V3] |

Die Images gibt es zusätzlich als Enterprise-Varianten (Tags mit `-enterprise`); Kalzit nutzt nur
die freien Tags. Für die Ein-Container-Variante werden die Linux-Binärdateien (amd64, arm64) ins
Kalzit-Image gelegt; für Compose werden die offiziellen Images mit fester Version angegeben
(Einschätzung zum Vorgehen; Lizenzpflichten siehe F1).
Offline-Betrieb: Die Victoria-Images werden mit fester Version und Digest angegeben; für
Installationen ohne Netz liegen sie als ladbares Image-Archiv (`docker load`) neben den
Compose-Dateien oder werden in eine lokale Registry gespiegelt. Der Speicher selbst lädt zur
Laufzeit nie etwas nach.

---

## 1. Kurze Antwort

**Ja, aber nicht als eigene Datenbank-Engine.** Empfohlen wird ein optionaler, gebündelter
"Begleitspeicher": Kalzit nimmt OpenTelemetry-Daten (OTLP) über einen eigenen, authentifizierten
Eingang an, ordnet sie der Organisation zu, filtert und begrenzt sie, und schreibt sie in
mitgelieferte, quelloffene Speicher-Programme (VictoriaMetrics, VictoriaLogs, VictoriaTraces;
alle Apache-2.0, alle mit Windows- und Linux-Binärdateien), die Kalzit selbst startet und
überwacht. Gelesen wird ausschließlich über die bestehenden, lesenden Datenquellen-Wege
(Prometheus-, Jaeger- und eine neue VictoriaLogs-Quelle). Alles ist aus, bis ein Admin es
einschaltet.

Begründung in drei Sätzen:
- Eine eigene Speicher-Engine in Rust (Option d) kostet nach Einschätzung 18 bis 36 PM bis zur
  Produktionsreife und danach dauerhaft Pflege, und sie verwässert den Kern "Daten, die keine
  Tabellen sind"; die Inhaber-Entscheidung "kein eigenes Datenbanksystem" (M11) spricht dagegen.
- Der Gegner im reinen Monitoring (Grafana mit Loki, Tempo, Mimir; SigNoz; OpenObserve) ist in
  der Tiefe nicht einzuholen, aber der Einstieg "ein Programm installieren, Daten schicken, fertig"
  ist es: genau dort verliert Kalzit heute Interessenten, die erst einen Prometheus-, Loki- oder
  Tempo-Server aufsetzen müssen (Einschätzung).
- Die Victoria-Familie ist im Dezember 2026 die einzige geprüfte Familie, die für Metriken, Logs
  und Traces je ein einzelnes Programm unter Apache-2.0 mit offiziellen Windows-Builds liefert;
  ClickHouse-basierte Stacks (SigNoz, Uptrace, HyperDX/ClickStack) scheitern an Windows.

Weg nach der Entscheidung (Abschnitte 0 und 7): Phase 0 in 0.10, Stand 22.12.2026 (VictoriaLogs- und
VictoriaTraces-Lesen), Phase 1 OTLP-Eingang für alle drei Signale, Phase 2 mitgelieferte Speicher
auf Windows, Linux und Docker; Phase 1 und 2 als Teil von M11. (Ursprünglich empfohlen war ein
neuer Meilenstein M12 und Traces und Logs vor Metriken.)

---

## 2. Ausgangslage in Kalzit

- Kalzit liest heute Prometheus und kompatible APIs (Mimir, Thanos, VictoriaMetrics,
  `server/src/datasources/prometheus.rs`), Loki (Log-Zeilen als `frame`), Tempo und Jaeger
  (Form `trace`), InfluxDB, Elasticsearch, ClickHouse, Graphite und weitere (PLAN Abschnitt 3).
- Eigene Daten: nur Metadaten in SQLite oder PostgreSQL (PLAN, Zeile "Eigene Daten"). Die
  Datei-Quelle liest CSV, JSON und NDJSON aus vom Admin erlaubten Ordnern; M11 plant einen
  "eigenen Datenspeicher für Dateien", ausdrücklich "Intern ein einfacher Speicher, kein
  Datenbankprodukt" (PLAN Abschnitt 12).
- Bausteine, die schon da sind: Traces werden bereits als OTLP-JSON exportiert
  (`server/src/analysis/export.rs`, `trace::to_otlp`); `prost` und `tonic` (gRPC) sind
  Abhängigkeiten für das Plugin-Protokoll; ein Prozess-Supervisor startet, prüft, startet nach
  Absturz mit Wartezeiten neu und stoppt Plugin-Prozesse (`server/src/plugins/supervisor.rs`).
  Ein gebündelter Speicher könnte dasselbe Prozessmodell nutzen (Einschätzung).
- Grundsätze, die jede Option erfüllen muss: offline voll nutzbar; Datenquellen nur lesend;
  Windows und Linux gleichwertig; ein Binary `kalzit`; Geheimnisse im eigenen verschlüsselten
  Speicher; Rechte auf dem Server bei jeder Anfrage; mehrere Organisationen je Installation;
  native Formen ohne implizite Umwandlung.

---

## 3. Optionen

### 3.1 Überblick

| | (a) Nur lesen | (b) OTLP-Eingang mit Weiterleitung | (c) Gebündelter Speicher (Begleitprozesse) | (d) Eigene Engine in Rust |
|---|---|---|---|---|
| Kurz | Wie heute | Kalzit nimmt OTLP an, prüft, ordnet der Org zu, leitet an vorhandenes Backend weiter | wie (b), plus mitgelieferte Speicherprogramme, von Kalzit gestartet und überwacht | Kalzit speichert und fragt selbst ab (z. B. Parquet + DataFusion + Tantivy) |
| Lizenz mit AGPL-3.0 | – | Rust-Crates `opentelemetry-proto`/`prost`/`tonic` Apache-2.0 bzw. MIT [R4] (ungeprüft für prost und tonic) | Victoria Apache-2.0 [V1-V3], Loki/Tempo AGPL-3.0 [G1]: beide verträglich [L1]; getrennter Prozess ohnehin "Zusammenstellung" (Einschätzung) | DataFusion Apache-2.0 [R1], Tantivy MIT [R2], DuckDB MIT [R3]: verträglich |
| Ein Binary | ja | ja | nein: `kalzit` bleibt ein Binary, die Speicher sind zusätzliche Programme im Paket (je 6-7 MiB gepackt unter Windows [V1-V3]) | ja |
| Windows | ja | ja | Victoria: offizielle Windows-Builds für alle drei [V1-V3]; ClickHouse: nein [C1] | ja (eigene Arbeit) |
| Offline | ja | ja, wenn das Ziel lokal ist | ja (Programme im Installer bzw. Image-Archiv für `docker load`, kein Download zur Laufzeit) | ja |
| Ressourcen | keine | gering: Puffer im Speicher, Durchsatzgrenzen | mittel; Herstellerangabe: VictoriaLogs bis 30x weniger RAM und 15x weniger Platte als Elasticsearch/Loki [V2] (nicht unabhängig geprüft) | offen, hängt ganz vom Entwurf ab |
| Aufbewahrung, Verdichtung | – | beim Ziel | in den Programmen: `-retentionPeriod` (Standard 7 Tage bei Logs und Traces), Plattengrenzen, Tages-Partitionen [V2, V3] | alles selbst bauen |
| Abfragesprachen | wie Quelle | wie Ziel | PromQL/MetricsQL (Metriken), LogsQL (Logs, kein LogQL) [V2], Jaeger-API und Teile der Tempo-Such-API (Traces, kein volles TraceQL) [V3] | selbst gewählt: SQL über DataFusion naheliegend; PromQL/LogQL/TraceQL nachbauen ist groß |
| Aufwand (Einschätzung) | 0 | 1,5-2,5 PM | +3-5 PM auf (b) | 18-36 PM bis produktionsreif, danach dauerhaft ca. 0,3-0,5 Stellen |
| Betriebsrisiko | keins | gering bis mittel: neue offene Ports, Lastspitzen | mittel: Prozesse, Upgrades der Programme, Plattenvoll, Backups großer Daten | hoch: Datenverlust, Korruption, Performance, Sicherheit liegen ganz bei Kalzit |
| Native Formen | unverändert | unverändert | Metriken → `frame`, Traces → `trace`, Logs → `frame` wie Loki oder `documents` für strukturierte OTel-Logs (offene Frage F3) | frei wählbar, auch Logs als `documents` |
| "Quellen nur lesend" | unverändert | bleibt: Eingang ist kein Datenquellen-Weg; geschrieben wird nur über den Eingang | bleibt: der Speicher ist Kalzits eigene Daten (wie M11-Dateispeicher), Abfragen darauf nur lesend | bleibt in gleicher Logik |

### 3.2 (a) Nur lesen bleiben

Kalzit bleibt Sicht- und Analyse-Schicht; Speicher liefern Prometheus, VictoriaMetrics, Loki,
Tempo, Jaeger und andere. Vorteil: kein neuer Betrieb, keine Haftung für Daten, voller Fokus auf
Graph und native Formen. Nachteil: Wer Kalzit ausprobieren will und noch kein Backend hat, muss
erst ein zweites und drittes System aufsetzen; gegen SigNoz und OpenObserve, die Speicher
mitbringen [S1, O1], fehlt der "alles in einem"-Einstieg. **Einschätzung:** tragbar, solange Kalzit
nicht als Monitoring-Produkt verkauft wird (Marktanalyse Abschnitt 5 empfiehlt genau das).

### 3.3 (b) OTLP-Eingang mit Weiterleitung

Kalzit öffnet OTLP/HTTP (Standardport 4318, Pfade `/v1/traces`, `/v1/metrics`, `/v1/logs`) und
optional OTLP/gRPC (4317) [OT1], prüft ein Eingangs-Token, ordnet die Daten einer Organisation zu,
wendet Filter und Begrenzungen an und leitet an ein konfiguriertes Ziel weiter (beliebiges
OTLP-Ziel, z. B. VictoriaMetrics `/opentelemetry/v1/metrics` [V4], VictoriaLogs, VictoriaTraces
`/insert/opentelemetry/v1/traces` [V3], Tempo, Loki).

- Nutzen allein: gering bis mittel. Ein OpenTelemetry Collector kann dasselbe (ungeprüft im
  Detail). Der Wert liegt in Kalzit-Eigenem: Org-Zuordnung, Rechte, Audit, Schwärzen von Feldern
  mit demselben Helfer wie bei der KI, Anzeige der Eingangsrate in Verwaltung.
- Risiko: Kalzit bekommt einen Schreibweg von außen. Er muss vom Lese-Weg der Datenquellen strikt
  getrennt sein (eigener Router, eigene Rechte, eigener Port wählbar).
- Ist die Voraussetzung für (c) und deshalb kein verlorener Aufwand.

### 3.4 (c) Gebündelter Speicher als Begleitprozess

Kalzit liefert Speicherprogramme mit (Installer-Option unter Windows, zusätzliches Paket unter
Linux), startet sie als Kindprozesse auf `127.0.0.1` mit Zufallsport, überwacht sie mit dem
vorhandenen Supervisor-Muster, schreibt über den Eingang aus (b) hinein und legt je Organisation
eine eingebaute, lesende Datenquelle "Kalzit-Telemetrie" an. In Docker (D1, Abschnitt 0) laufen
die Programme als offizielle Container im Compose-Aufbau oder im Kalzit-Image. Offline-Betrieb: Die Victoria-Images werden mit fester Version und Digest angegeben; für
Installationen ohne Netz liegen sie als ladbares Image-Archiv (`docker load`) neben den
Compose-Dateien oder werden in eine lokale Registry gespiegelt. Der Speicher selbst lädt zur
Laufzeit nie etwas nach.

Kandidaten im Vergleich (Lizenzen und Windows-Artefakte aus der GitHub-API am 19.12.2026):

| Kandidat | Signale | Lizenz | Sprache | Windows-Build in letzter Version | Multi-Tenant im Einzelknoten | Einbettung |
|---|---|---|---|---|---|---|
| VictoriaMetrics v1.158.0 | Metriken | Apache-2.0 [V1] | Go | ja (`victoria-metrics-windows-amd64`) [V1] | nein, Mandanten nur im Cluster (`/insert/<tenant>/…`) [V4] | Prozess |
| VictoriaLogs v1.56.0 | Logs | Apache-2.0 [V2] | Go | ja [V2] | ja, `AccountID`/`ProjectID` per Header, aber ohne eigene Rechteprüfung [V2] | Prozess |
| VictoriaTraces v0.13.0 | Traces | Apache-2.0 [V3] | Go | ja [V3] | ja, wie VictoriaLogs, ohne eigene Rechteprüfung [V3] | Prozess; Version 0.x, erst seit 07/2025 [V3] |
| GreptimeDB v1.3.3 | Metriken, Logs, Traces | Apache-2.0, Enterprise-Funktionen kostenpflichtig [GT1] | Rust | ja (tar.gz) [GT1] | (ungeprüft) | Prozess; als Rust-Bibliothek nicht vorgesehen (ungeprüft) |
| OpenObserve v1.3.0-rc2 | Logs, Metriken, Traces, RUM | AGPL-3.0; Enterprise-EULA [O1, O2] | Rust | laut Download-Seite ja [O2]; im letzten GitHub-Release keine Windows-Datei | RBAC, SSO, Mandanten mit Quoten nur Enterprise [O2] | eigenes Produkt mit eigener UI |
| Parseable v3.2.9 | Logs, Metriken, Traces | AGPL-3.0 [P1] | Rust | ja (`.exe`) [P1] | (ungeprüft) | eigenes Produkt mit eigener UI |
| Loki v3.7.11 / Tempo v3.1.2 | Logs / Traces | AGPL-3.0 [G1] | Go | ja (Loki `.exe`, Tempo tar.gz) [G2] | ja (ungeprüft im Detail) | Prozess; Mimir hat keinen Windows-Server-Build, nur `mimirtool` [G2] |
| ClickHouse v26.3 LTS | alles (SQL) | Apache-2.0 [C1] | C++ | nein; offiziell nur über WSL [C1] | Datenbanken/Benutzer | scheidet für Windows-Server aus |

**Einschätzung:** Die Victoria-Familie passt am besten: Apache-2.0, je ein kleines Programm ohne
Abhängigkeiten, offizielle Windows-Builds, OTLP-Eingang, Aufbewahrung per Schalter, und Kalzit
kann Metriken (Prometheus-API) und Traces (Jaeger-API) schon lesen. Schwächen: VictoriaTraces ist
jung (0.x); LogsQL ist eine dritte Log-Sprache neben LogQL und Elasticsearch; VictoriaMetrics
trennt Organisationen im Einzelknoten nicht selbst (offene Frage F2). Loki und Tempo wären die
naheliegende Alternative, weil Kalzit sie schon liest, aber Mimir fehlt unter Windows und
der Betrieb von Loki/Tempo im Einzelprozess ist für kleine Installationen nicht ihr
Schwerpunkt (ungeprüft). OpenObserve und Parseable sind vollständige Produkte mit eigener UI:
sie zu bündeln hieße, ein Konkurrenzprodukt mitzuliefern.

Aufwand (Einschätzung, auf (b)): Prozessführung und Gesundheitsprüfung 0,5-1 PM; Paketierung MSI
und Linux-Pakete mit Prüfsummen 0,5-1 PM; Verwaltung (Aufbewahrung, Plattengrenze, Status,
Eingangs-Token je Org) mit Board 1-1,5 PM; neue VictoriaLogs-Quelle mit LogsQL 0,5-1 PM;
Datensicherung und Upgrades 0,5 PM. Zusammen 3-5 PM.

### 3.5 (d) Eigene Engine in Rust

Bausteine gäbe es: Apache Arrow und DataFusion (SQL-Engine, Apache-2.0) [R1], Parquet-Dateien,
Tantivy für Volltextsuche (MIT) [R2]; OpenObserve, Parseable und GreptimeDB zeigen, dass
Rust-Observability-Speicher auf diesen Bausteinen funktionieren [O1, P1, GT1]. Dennoch:

- Diese drei Projekte sind eigene Firmen mit eigenen Teams, deren ganzes Produkt der Speicher ist
  (Einschätzung). Kalzit hat laut Marktanalyse zwei Beitragende.
- Abfragesprachen: Nutzer erwarten PromQL für Metriken; LogQL und TraceQL nachzubauen ist je ein
  eigenes Projekt. Nur SQL anzubieten wäre ein Bruch mit Grafana-Import und vorhandenen Abfragen.
- Ein Fehler kostet hier Daten, nicht nur eine Anzeige.
- Widerspricht der Inhaber-Entscheidung "kein eigenes Datenbanksystem" (PLAN Abschnitt 12).

**Einschätzung:** nicht empfohlen. Aufwand 18-36 PM bis produktionsreif (Metriken, Logs, Traces
mit Aufbewahrung, Verdichtung, Wiederherstellung nach Absturz, Abfragen), danach dauerhafte
Pflege.

---

## 4. Was Wettbewerber tun

| Produkt | Speicher | Lizenz | Ein-Programm-Geschichte | Windows-Server |
|---|---|---|---|---|
| Grafana mit LGTM | Loki (Logs), Tempo (Traces), Mimir (Metriken), Pyroscope (Profile), je eigener Dienst; Objektspeicher für Produktion (ungeprüft im Detail) | Grafana, Loki, Tempo AGPL-3.0 seit 2021 [G1]; Mimir und Pyroscope AGPL-3.0 [G2] | Mimir hat einen monolithischen Modus (`-target=all`) [G3], für Loki und Tempo gibt es ähnliche Modi (ungeprüft); `grafana/otel-lgtm` bündelt Collector, Prometheus, Tempo, Loki, Pyroscope und Grafana in einem Docker-Image, laut Hersteller für Entwicklung, Demo und Test [G4] | Grafana ja (MSI); Loki und Tempo mit Windows-Build, Mimir ohne [G2] |
| SigNoz | ClickHouse; eigener OTel Collector schreibt direkt hinein [S2] | MIT, Verzeichnis `ee/` unter eigener Lizenz [S1] | Seit 2025 ein Binary für UI, API, Alertmanager, OpAMP; ClickHouse und Collector bleiben eigene Prozesse [S3] | nein (Linux, Docker, K8s) [S3] |
| OpenObserve | Parquet (lokal oder Objektspeicher), Metadaten SQLite oder PostgreSQL [O2] | AGPL-3.0 seit 11/2023 (vorher Apache-2.0) [O1]; Enterprise unter EULA, kostenlos bis 50 GB/Tag [O2] | ein Programm in Rust [O1] | ja laut Download-Seite [O2] |
| Uptrace | ClickHouse für Daten, PostgreSQL für Metadaten [U1] | AGPL-3.0 (vorher BSL) [U1] | Binary für Uptrace selbst, ClickHouse getrennt [U1] | Uptrace-`.exe` vorhanden [U1]; ClickHouse nicht nativ [C1] |
| HyperDX / ClickStack | ClickHouse; ClickStack = OTel Collector + ClickHouse + HyperDX-UI [H1] | HyperDX MIT [H1]; seit 03/2025 Teil von ClickHouse Inc. [H2] | Docker-Bündel (ungeprüft im Detail) | nein (ClickHouse) [C1] |
| Quickwit | eigener Such-Index auf Tantivy, Objektspeicher; Logs und Traces, Jaeger- und OTel-nativ [Q1] | Apache-2.0 [Q1]; seit 01/2025 Teil von Datadog [Q2] | Indexer und Searcher, Kubernetes-orientiert [Q1] | kein Windows-Build in v0.9.3 [Q1] |
| Parseable | spaltenorientierter "Data Lake" auf Objektspeicher oder lokal (`local-store`), SQL und PromQL [P1] | AGPL-3.0 [P1]; Enterprise kostenpflichtig (ungeprüft im Detail) | ein Programm [P1] | ja (`.exe`) [P1] |
| VictoriaMetrics, VictoriaLogs, VictoriaTraces | je eigene Engine, lokale Platte, Tages-Partitionen [V2, V3] | Apache-2.0; Enterprise-Builds zusätzlich [V1-V3] | je ein Programm ohne Abhängigkeiten, Einzelknoten oder Cluster [V2, V3] | ja, alle drei [V1-V3] |

Muster im Markt (Einschätzung):
- Die erfolgreichen offenen Monitoring-Produkte sind entweder Speicher mit eigener UI (SigNoz,
  OpenObserve, Uptrace, Parseable) oder eine UI, deren Hersteller die Speicher als getrennte
  Produkte baut (Grafana). Keines baut UI und Speicher mit einem kleinen Team gleichzeitig von
  Grund auf.
- Zwei Speicher-Firmen wurden 2025 übernommen (Quickwit durch Datadog [Q2], HyperDX durch
  ClickHouse [H2]); der Markt konsolidiert sich um wenige Engines.
- Windows als Server ist im Observability-Speicher fast nur bei Victoria, Parseable, OpenObserve
  und teilweise Grafana belegt.

---

## 5. Passung und Risiken

### 5.1 Passung zur Positionierung

Die Marktanalyse empfiehlt "Das Dashboard für Daten, die keine Tabellen sind" und rät davon ab,
Kalzit als Grafana-Alternative im Monitoring zu verkaufen. Daraus folgt (Einschätzung):

- **Stärkt:** ein Einstieg ohne Vorarbeit ("Kalzit installieren, Daten schicken"); Traces landen
  direkt in der Form `trace` und damit in Service-Map als `graph`, der Brücke zum Graph-Kern;
  Offline- und Windows-Kunden (Behörden, Industrie) bekommen einen vollständigen Stack aus einer
  Hand, den es dort sonst kaum gibt (Abschnitt 4).
- **Verwässert:** jede Stunde Speicherbetrieb fehlt bei Graph-Tiefe; Erwartungen von
  Monitoring-Kunden (Hochverfügbarkeit des Speichers, Petabyte, APM-Funktionen) passen nicht zum
  Team; Support-Anfragen verschieben sich zu "meine Logs sind weg".
- Ergebnis: Ein **Begleitspeicher für kleine und mittlere Installationen** stärkt, ein
  **Anspruch auf Skalierung** verwässert. Die Doku sollte ausdrücklich sagen: für große Mengen ein
  eigenes Backend betreiben und mit Kalzit lesen.

### 5.2 Was es für das kleine Team bedeutet

- Laufende Pflege (Einschätzung): Versionen der drei Programme nachziehen (die letzten Versionen erschienen am 07.12., 11.12. und
  05.11.2026 [V1-V3]), Sicherheitsmeldungen der Programme beobachten,
  CI-Tests auf Windows und Linux mit echten Prozessen, größere Pakete.
- CI-Last: Ingest-Tests mit echten Speichern verlängern das Gate; sie gehören in die volle Suite,
  nicht ins schnelle Gate (Einschätzung).
- Haftung: Daten der Nutzer liegen erstmals in Kalzits Verantwortung (außer Metadaten und
  Snapshots).

### 5.3 Risiken je Option

| Risiko | (b) | (c) | (d) |
|---|---|---|---|
| Lastspitzen legen den Kalzit-Server lahm | mittel, mit Grenzen und Puffer | mittel, Speicher in eigenem Prozess entkoppelt | hoch, alles in einem Prozess |
| Platte voll | gering | mittel, mit Plattengrenze der Programme [V2, V3] | hoch |
| Datenverlust bei Absturz | beim Ziel | beim Programm | bei Kalzit |
| Abhängigkeit von Dritt-Projekt | gering | mittel (Victoria-Firma; Apache-2.0 erlaubt Weiterpflege) | keine |
| Rechte-Lecks zwischen Organisationen | gering | mittel (F2) | mittel |

---

## 6. Sicherheit und Datenschutz

**Eingang und Authentifizierung**
- Eigener Eingang, getrennt vom Lese-Weg: eigener Router, wählbarer eigener Port (4318/4317
  üblich [OT1]), TLS wie der Hauptserver, aus per Standard.
- Eingangs-Token je Organisation (nicht die Service-Account-Token der API): nur Schreiben in den
  Telemetrie-Speicher, keine anderen Rechte, im verschlüsselten Geheimnisspeicher als Hash,
  zurückziehbar, mit Ablauf. Neues Recht, z. B. `telemetry:ingest-tokens` (Org-Admin).
- Grenzen je Token und Org: Anfragegröße, Rate, Tagesmenge; Überschreitung mit HTTP 429, nie mit
  stillem Verwerfen.
- Audit: Anlegen, Rotieren, Zurückziehen von Token; Eingangsmengen als Zahlen, ohne Inhalt.

**Trennung der Organisationen**
- Die Org kommt nur aus dem Token, nie aus Daten oder Headern des Absenders.
- VictoriaLogs und VictoriaTraces trennen über `AccountID`/`ProjectID`, prüfen aber selbst keine
  Rechte [V2, V3]: Kalzit setzt die Header, die Programme lauschen nur auf `127.0.0.1` mit
  Zufallsport. VictoriaMetrics im Einzelknoten kennt keine Mandanten [V4]: entweder ein Prozess je
  Org, ein von Kalzit erzwungenes Label (Abfragen nur über gespeicherte, von Kalzit ergänzte
  Filter; ungeprüft, ob dafür ein Parameter der Abfrage-API reicht) oder der Cluster-Modus
  (offene Frage F2).
- Lokale Prozesse sind für andere Benutzer derselben Maschine erreichbar (Einschätzung); unter
  Linux daher Unix-Sockets oder ein eigener Benutzer, unter Windows ein Port nur auf Loopback plus
  Prüfung im Board.

**Personenbezogene Daten in Logs**
- Logs und Traces enthalten erfahrungsgemäß IP-Adressen, Benutzernamen, E-Mail-Adressen und
  Tokens (Einschätzung). Kalzit sollte beim Eingang schwärzen können: Regeln je Org (Felder
  entfernen, Muster maskieren) mit demselben Schwärzungs-Helfer wie bei der KI (CLAUDE.md, M4).
- Aufbewahrung je Org, nur verkürzbar gegenüber dem Server-Wert, wie bei KI-Chats.
- Löschen auf Anfrage (DSGVO) ist in Log-Speichern teuer; VictoriaLogs-Löschfunktionen müssen vor
  dem Board geprüft werden (ungeprüft).

**Verschlüsselung im Ruhezustand**
- Die Victoria-Programme verschlüsseln ihre Dateien nach den gelesenen Seiten nicht selbst
  (ungeprüft). Kalzits Geheimnisschlüssel (`KALZIT_SECRETS_KEY`, DPAPI, systemd-Credentials) kann
  deshalb nur Token und Einstellungen schützen, nicht die Telemetrie.
- Entschieden (D7): Plattenverschlüsselung (BitLocker, LUKS) nur in der Doku verlangen, ohne
  Hinweis in Verwaltung; Sicherungen des Speichers mit dem vorhandenen verschlüsselten Archiv
  (Sicherungen, 0.7.5) nur auf Wunsch, weil die Mengen groß sind.
- Option (d) wäre die einzige mit eigener Verschlüsselung; das allein rechtfertigt den Aufwand
  nicht (Einschätzung).

---

## 7. Empfehlung und Phasen

**Empfehlung:** Option (c) mit der Victoria-Familie, gestuft, aus per Standard. Option (d) nicht.
Der Inhaber ist dem am 19.12.2026 gefolgt, mit Docker als drittem Weg, allen drei Signalen
gleichzeitig und M11 statt eines neuen M12 (Abschnitt 0).

Phasen nach den Entscheidungen vom 19.12.2026 (Abschnitt 0; alle drei Signale gleichzeitig nach
D4, Phasen 1 und 2 in M11 nach D5, Docker nach D1):

| Phase | Inhalt | Aufwand (Einschätzung) | Meilenstein |
|---|---|---|---|
| 0 | Lesen: neue Quelle VictoriaLogs (LogsQL; strukturierte Logs als `documents`, reine Textzeilen als `frame`, Umwandlung als sichtbarer Schritt nach D6); neue Art oder Prüfung der Jaeger-Quelle für VictoriaTraces (Form `trace`); VictoriaMetrics liest die Prometheus-Quelle schon; Doku "empfohlener Begleit-Stack" | 0,5-1 PM | 0.10 (D3, Stand 22.12.2026) |
| 1 | OTLP-Eingang für Metriken, Logs und Traces gleichzeitig (HTTP zuerst, gRPC danach) mit Token je Org im Geheimnisspeicher, Grenzen, Schwärzung, Audit; Weiterleitung an konfigurierte OTLP-Ziele je Signal; Verwaltung > Telemetrie-Eingang; Board vorher | 2-3 PM | M11 |
| 2 | Mitgelieferte Speicher, alle drei gleichzeitig: Windows (MSI-Option) und Linux (Paket) mit Kindprozessen unter Kalzits Überwachung; Docker als Compose-Aufbau mit den offiziellen Victoria-Images (Standard) und als Ein-Container-Variante mit den Programmen im Kalzit-Image; Org-Trennung auch für Metriken (F2); Aufbewahrung und Plattengrenze je Server und Org; eingebaute Datenquelle "Kalzit-Telemetrie" je Org; Statusseite; Upgrades mit Kalzit-Versionen; Doku zur Plattenverschlüsselung (D7) | 4-6 PM | M11 |
| 3 (offen) | Profile (Pyroscope-artig) bräuchten eine fünfte Form und ein Flamegraph-Panel; D8 offen, Empfehlung: nicht jetzt, nur bei Nachfrage | nicht geschätzt | offen |

Folgen der Abweichungen (Einschätzung):
- D4 (alle drei gleichzeitig): Phase 1 und 2 wachsen gegenüber der ersten Schätzung um etwa
  0,5 bzw. 1 PM, weil die Org-Trennung für Metriken (F2) nicht nachgelagert werden kann und drei
  Prozesse von Anfang an getestet werden müssen.
- D1 mit Docker: Compose-Dateien, die Ein-Container-Variante und deren Tests kommen dazu
  (in Phase 2 enthalten, etwa 0,5-1 PM).
- D5 (in M11): M11 hat damit vier Teile (Mehrmodell-Quellen, Datei-Speicher, volles Zabbix,
  Telemetrie-Speicher). Der Telemetrie-Speicher übernimmt die Regeln des Datei-Speichers ("Kalzits
  eigene Daten, Abfragen nur lesend"); die Reihenfolge der vier Teile entscheidet der Inhaber zu
  Beginn von M11 (PLAN Abschnitt 12).

Abgrenzung zur Entscheidung "kein eigenes Datenbanksystem": Mitgelieferte, unveränderte
Fremd-Programme sind kein eigenes Datenbanksystem; der Inhaber hat das mit D1 bestätigt.

---

## 8. Offene Fragen

- **F1 Lizenzpflichten beim Mitliefern:** Apache-2.0 verlangt NOTICE-Dateien im Paket; bei AGPL-
  Programmen (falls Loki/Tempo statt Victoria) zusätzlich Quellangebot. Vor Phase 2 prüfen.
- **F2 Org-Trennung bei Metriken:** VictoriaMetrics-Einzelknoten ohne Mandanten [V4]. Prozess je
  Org, erzwungenes Label oder Cluster-Modus? Mit Messung im Board entscheiden.
- **F3 Form der Logs:** entschieden mit D6 (strukturierte Logs `documents`, Textzeilen `frame`).
  Offen bleibt, wie die vorhandenen Log-Panels `documents` anzeigen; das klärt das Board.
- **F4 Windows-Dienst:** Die Programme laufen als Kindprozesse des Kalzit-Dienstes; Verhalten bei
  Dienst-Stopp, Update und Absturz unter Windows muss vor dem Board ausprobiert werden. Eine ältere
  Version von VictoriaMetrics nannte Einschränkungen beim Löschen von Snapshots unter Windows
  (v1.90.0, 2023; aktueller Stand ungeprüft) [V5].
- **F5 Hochverfügbarkeit:** Kalzit unterstützt mehrere Server mit PostgreSQL. Der Begleitspeicher
  wäre zunächst nur auf einem Server (Leiter); bei mehreren Servern ein externes Backend
  empfehlen?
- **F6 LogsQL statt LogQL:** Grafana-Importe mit Loki-Panels würden nicht automatisch auf den
  Begleitspeicher zeigen. Reicht ein Hinweis im Import-Bericht?
- **F7 Sicherungen:** Telemetrie in die Kalzit-Sicherung aufnehmen (groß) oder getrennt mit den
  Werkzeugen der Programme (`vmbackup`)?

---

## 9. Entscheidungsvorlage für den Inhaber

Jeweils die empfohlene Option zuerst. Am 19.12.2026 entschieden: D1 bis D7, siehe Abschnitt 0;
D8 ist offen.

**D1 Grundsatz: Speichert Kalzit Telemetrie selbst?**
1. Ja, als optionaler, gebündelter Begleitspeicher aus Fremd-Programmen, aus per Standard; keine
   eigene Engine (empfohlen)
2. Nein, Kalzit bleibt reine Lese-Schicht (nur Phase 0)
3. Ja, mit eigener Engine in Rust

**D2 Speicher-Familie für Phase 2**
1. VictoriaMetrics, VictoriaLogs, VictoriaTraces (Apache-2.0, Windows-Builds) (empfohlen)
2. Loki und Tempo plus Prometheus (AGPL bzw. Apache-2.0; Kalzit liest sie schon, Mimir ohne Windows)
3. GreptimeDB (Apache-2.0, Rust, ein Programm für alle Signale; Mandanten und Windows-Reife vorher prüfen)

**D3 Phase 0 (VictoriaLogs- und VictoriaTraces-Lesen) jetzt einplanen?**
1. Ja, als kleine Quelle in 0.9.x, unabhängig von D1 (empfohlen)
2. Erst zusammen mit Phase 1
3. Nein

**D4 Signale im ersten Schritt**
1. Traces und Logs zuerst, Metriken danach (Traces führen direkt zu `trace` und Service-Map als Graph) (empfohlen)
2. Alle drei gleichzeitig
3. Nur Metriken

**D5 Meilenstein für Phase 1 und 2**
1. Neuer Meilenstein M12 nach M11 (empfohlen)
2. Als vierter Teil in M11
3. Nach M12, erst bei Nachfrage von Nutzern

**D6 Form strukturierter Logs**
1. `documents` für strukturierte OTel-Logs, `frame` für reine Textzeilen, Umwandlung als sichtbarer Schritt (empfohlen)
2. Immer `frame` wie bei Loki heute
3. Im Board entscheiden

**D7 Verschlüsselung der Telemetrie im Ruhezustand**
1. Plattenverschlüsselung verlangen (BitLocker, LUKS) und in Verwaltung darauf hinweisen; Token im Geheimnisspeicher (empfohlen)
2. Ohne Hinweis, nur Doku
3. Eigene Verschlüsselung (nur mit Option d möglich)

**D8 Profile (Continuous Profiling)**
1. Nicht jetzt; erst bei Nachfrage, dann mit eigenem Board für eine fünfte Form (empfohlen)
2. In M12 mitplanen

---

## 10. Quellen (alle abgerufen am 19.12.2026)

Kalzit (lokal, `main` e4603582a): `CLAUDE.md`; `docs/PLAN.md` (Abschnitte 1, 3, 12);
`server/src/datasources/prometheus.rs`; `server/src/analysis/export.rs`;
`server/src/plugins/supervisor.rs`; `server/Cargo.toml`; Marktanalyse vom 19.12.2026 (nicht im
Repository).

GitHub-API (Lizenz `repos/<repo>`, letzte Version und Windows-Dateien `repos/<repo>/releases/latest`):
VictoriaMetrics/VictoriaMetrics, VictoriaMetrics/VictoriaLogs, VictoriaMetrics/VictoriaTraces,
openobserve/openobserve, parseablehq/parseable, GreptimeTeam/greptimedb, quickwit-oss/quickwit,
SigNoz/signoz, uptrace/uptrace, hyperdxio/hyperdx, grafana/loki, grafana/tempo, grafana/mimir,
grafana/pyroscope, prometheus/prometheus, ClickHouse/ClickHouse, duckdb/duckdb,
quickwit-oss/tantivy, open-telemetry/opentelemetry-rust.

- [V1] VictoriaMetrics, Releases, https://github.com/VictoriaMetrics/VictoriaMetrics/releases ; Single-node, https://docs.victoriametrics.com/victoriametrics/single-server-victoriametrics/
- [V2] VictoriaLogs, Dokumentation, https://docs.victoriametrics.com/victorialogs/ ; Releases, https://github.com/VictoriaMetrics/VictoriaLogs/releases
- [V3] VictoriaTraces, Dokumentation, https://docs.victoriametrics.com/victoriatraces/ ; Abfragen, https://docs.victoriametrics.com/victoriatraces/querying/ ; Changelog 2025, https://docs.victoriametrics.com/victoriatraces/changelog/changelog_2025/ ; Releases, https://github.com/VictoriaMetrics/VictoriaTraces/releases
- [V4] VictoriaMetrics, OpenTelemetry-Eingang, https://docs.victoriametrics.com/victoriametrics/integrations/opentelemetry/ ; URL-Beispiele (Cluster mit Mandant), https://docs.victoriametrics.com/url-examples/
- [V5] VictoriaMetrics v1.90.0 Release Notes (Windows-Builds), https://github.com/VictoriaMetrics/VictoriaMetrics/releases/tag/v1.90.0
- [V6] Docker Hub, offizielle Images und Tags (Architekturen aus der Docker-Hub-API), https://hub.docker.com/r/victoriametrics/victoria-metrics , https://hub.docker.com/r/victoriametrics/victoria-logs , https://hub.docker.com/r/victoriametrics/victoria-traces
- [G1] Grafana Labs, Relizenzierung auf AGPLv3, https://grafana.com/blog/2021/04/20/grafana-loki-tempo-relicensing-to-agplv3
- [G2] Releases: https://github.com/grafana/loki/releases , https://github.com/grafana/tempo/releases , https://github.com/grafana/mimir/releases , https://github.com/grafana/pyroscope/releases
- [G3] Grafana Mimir, Deployment modes, https://grafana.com/docs/mimir/latest/references/architecture/deployment-modes/
- [G4] Docker OpenTelemetry LGTM, https://grafana.com/docs/opentelemetry/docker-lgtm/ ; https://grafana.com/blog/an-opentelemetry-backend-in-a-docker-image-introducing-grafana-otel-lgtm/
- [S1] SigNoz, Lizenzdatei, https://github.com/SigNoz/signoz/blob/main/LICENSE
- [S2] SigNoz, Architektur, https://signoz.io/docs/architecture/
- [S3] SigNoz, Single Binary, https://signoz.io/blog/launching-signoz-single-binary
- [O1] OpenObserve, README, https://github.com/openobserve/openobserve ; Wechsel auf AGPL, https://openobserve.ai/blog/what-are-apache-gpl-and-agpl-licenses-and-why-openobserve-moved-from-apache-to-agpl/
- [O2] OpenObserve, Download und Editionen, https://openobserve.ai/download
- [U1] Uptrace, Repository und Changelog, https://github.com/uptrace/uptrace ; https://github.com/uptrace/uptrace/blob/master/CHANGELOG.md
- [H1] HyperDX, Lizenz, https://github.com/hyperdxio/hyperdx/blob/main/LICENSE ; ClickStack, https://clickhouse.com/docs/clickstack/self-configured/architecture
- [H2] ClickHouse übernimmt HyperDX (03/2025), https://clickhouse.com/blog/clickhouse-acquires-hyperdx-the-future-of-open-source-observability
- [Q1] Quickwit, README, https://github.com/quickwit-oss/quickwit
- [Q2] Datadog übernimmt Quickwit (01/2025), https://www.datadoghq.com/blog/datadog-acquires-quickwit/ ; https://quickwit.io/blog/quickwit-joins-datadog
- [P1] Parseable, README, https://github.com/parseablehq/parseable
- [GT1] GreptimeDB, README, https://github.com/GreptimeTeam/greptimedb ; Produktseite, https://greptime.com/product/db
- [C1] ClickHouse unter Windows (WSL), https://clickhouse.com/docs/install/windows ; Cross-Build für Windows, https://clickhouse.com/docs/resources/develop-contribute/build/build-cross-windows
- [R1] Apache DataFusion, https://datafusion.apache.org/user-guide/introduction.html
- [R2] Tantivy, https://github.com/quickwit-oss/tantivy
- [R3] DuckDB, https://github.com/duckdb/duckdb
- [R4] OpenTelemetry Rust, https://github.com/open-telemetry/opentelemetry-rust
- [OT1] OpenTelemetry Protocol Exporter (Ports 4317/4318, Pfade), https://opentelemetry.io/docs/specs/otel/protocol/exporter/
- [L1] Free Software Foundation, Lizenzliste (Apache-2.0 mit GPLv3 verträglich), https://www.gnu.org/licenses/license-list.html#apache2
