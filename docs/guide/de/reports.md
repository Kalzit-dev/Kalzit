[English](../reports.md) | Deutsch

# Berichte

Ein Bericht schickt ein Dashboard nach Zeitplan per E-Mail: alle Panels oder einige davon, als
PDF-Datei, als CSV-Dateien oder beides. Kalzit zeichnet die PDF selbst, auf dem Server, ohne
Browser und ohne externen Dienst; sie sieht dem Dashboard ähnlich, ist ihm aber nicht gleich.

## In der Oberfläche

**Berichte** in der Hauptnavigation, nach Alerting, listet die Berichte der Organisation: was
jeder sendet, seinen Zeitplan, seine Empfänger und sein Format, mit dem Zustand als Wort beim Namen
und dem Grund eines Problems in der Zeile, zusammen mit dem Schritt, der hilft. Filtere nach
„Meine“ und „Mit Problemen“ (ausgesetzt, oder der letzte Lauf ist fehlgeschlagen oder hat nur
einen Teil der Empfänger erreicht) oder suche nach Bericht und Dashboard. Im Zeilenmenü kannst du
bearbeiten, pausieren, jetzt senden, duplizieren und löschen. Der Eintrag erscheint mit
`reports:read`, solange Berichte für den Server und die Organisation an sind.

- **Neuer Bericht** öffnet den Editor als ein Formular: Name, Dashboard und Panels, Zeitraum und
  Variablen, Zeitplan mit seiner Zeitzone, Empfänger, Format und Sprache. **So kommt er an** neben
  dem Formular sagt den Bericht als Satz und listet die nächsten Läufe. Vor dem Speichern gilt
  nichts: Einen neuen Bericht legst du mit **Bericht anlegen** in der Leiste am unteren Rand an; bei
  einem gespeicherten nennt die Leiste die Änderungen und speichert oder verwirft sie, und wer mit
  Änderungen geht, wird erst gefragt. Was fehlt, steht über dem Formular, jeder Eintrag ein Weg zu
  seinem Feld; ein abgelehnter Empfänger ist bei der Person markiert, die er nennt.
- Ein gespeicherter Bericht hat drei Reiter: **Einstellungen**, **Vorschau** und **Läufe**.
  Ungespeicherte Änderungen bleiben, während du zwischen ihnen wechselst. Im Kopf stehen
  **Jetzt senden** und **Mehr** (pausieren oder fortsetzen, duplizieren, Dashboard öffnen, löschen).
- **Bericht anlegen…** im Menü eines Dashboards öffnet denselben Editor für dieses Dashboard, mit
  dem dort gewählten Zeitraum und den Werten der Variablen. Das Menü führt auch zu den Berichten,
  die das Dashboard schon hat.
- **Empfänger** fügst du über Name oder Adresse hinzu: Mitglieder der Organisation und Adressen
  außerhalb, wo die Organisation sie erlaubt. Dafür liest Kalzit die Mitgliederliste, was
  `users:read` braucht.
- **Vorschau** zeichnet das Formular, wie es gerade steht, als PDF, mit demselben Renderer wie ein
  Lauf, den Daten von jetzt und deinen eigenen Rechten, und sendet nichts. Sie zeigt die Datei neben
  der größten erlaubten E-Mail und je Panel, ob es in der PDF und in den CSV-Dateien steht.
  **Nur an mich senden** schickt einen Testlauf nur an dich, wenn du das Dashboard lesen darfst wie
  jeder Empfänger. Bleibt der Rahmen der PDF hinter einem Reverse Proxy leer, sieh dir
  [dessen Header](reverse-proxy.md#was-jeder-proxy-tun-muss) an.
- **Jetzt senden** fragt vorher nach: Der Bericht geht an alle Empfänger, nicht nur an dich. Ohne
  Mailserver, bei ausgeschalteten Berichten oder solange der Bericht pausiert oder ausgesetzt ist,
  ist es aus, mit dem Grund.
- **Läufe** zählt die Probleme der letzten 30 Tage und listet jeden Lauf mit seinem Auslöser und
  dem Ergebnis in Worten; ein Lauf öffnet sich mit dem, was passiert ist, und dem, was du tun
  kannst. Läufe, die noch unterwegs sind, aktualisieren sich selbst.
- **Übernehmen** im Hinweis eines ausgesetzten Berichts einer anderen Person macht ihn zu deinem:
  Er läuft dann mit deinen Rechten. **Duplizieren** legt eine Kopie an, die mit deinen Rechten
  läuft.
- Auf dem Telefon zeigt die Liste zwei Zeilen je Bericht, die Läufe öffnen sich unter sich selbst,
  und die Vorschau listet die Dateien mit **In neuem Tab öffnen**, statt die PDF in der Seite zu
  zeigen.

Ohne Mailserver sagen die Seiten das, mit dem Weg zu Verwaltung > Server > E-Mail für Server-Admins. Die
Einstellungen stehen unter Verwaltung > Server > Berichte (Server) und Verwaltung > Organisation > Berichte. Die API (`/api/orgs/{orgId}/reports`) steht weiter unten.

## Was ein Bericht enthält

- **Dashboard und Panels.** Alle Panels in der Reihenfolge des Dashboards oder die Panels, die du
  wählst. Ein Panel, das später aus dem Dashboard entfernt wird, zeigt in der PDF einen Hinweis.
- **Zeitraum.** Der des Dashboards oder ein eigener des Berichts: `now-7d` bis `now`, gerundete
  Zeiträume wie `now-1d/d` bis `now-1d/d` (gestern, Mitternacht bis Mitternacht) oder `now-1M/M`
  bis `now-1M/M` (letzter Monat) oder feste Daten. Tage, Wochen, Monate und Jahre zählen nach dem
  Kalender der Zeitzone des Berichts; Wochen beginnen am Montag. Geschäftsjahre und Quartale gibt
  es in Berichten nicht.
- **Variablen.** Feste Werte für die Variablen des Dashboards. Variablen, die du offen lässt,
  nehmen den Wert, mit dem das Dashboard öffnet: den gespeicherten, sonst „Alle“, wo die Variable
  es anbietet, sonst ihre erste Auswahl. Die Auswahl einer Abfragevariable liest Kalzit bei jedem
  Lauf neu, mit den Rechten des Erstellers. Findet die Abfrage nichts, sagen es die Panels, die
  die Variable nutzen, und der Lauf gilt als fehlgeschlagen.
- **Zeitplan.** Täglich, wöchentlich (an gewählten Tagen) oder monatlich (an einem Tag; in
  kürzeren Monaten am letzten Tag) zu einer Uhrzeit oder ein Cron-Ausdruck mit fünf Feldern
  (Minute, Stunde, Tag des Monats, Monat, Wochentag). Ein Bericht läuft höchstens alle 15 Minuten.
- **Zeitzone.** Wann der Zeitplan läuft und wie Zeiten im Bericht stehen. Ein Bericht um 08:00
  läuft im Sommer und im Winter um 08:00. Eine Zeit, die es beim Vorstellen der Uhren nicht gibt,
  läuft, wenn die Lücke endet (02:30 wird 03:00); eine Zeit, die beim Zurückstellen zweimal
  vorkommt, läuft einmal.
- **Format.** PDF, CSV oder beides. CSV-Dateien brauchen das Recht, Daten zu exportieren
  (`data:export`): Der Ersteller braucht es, und nur Empfänger, die es haben, bekommen die
  CSV-Dateien. Alle anderen und jede Adresse außerhalb der Organisation bekommen nur die PDF; der
  Verlauf der Läufe zählt sie. **Alle Abfragen in einer CSV-Datei** schreibt alles in eine einzige
  Datei (unten); ohne die Option hat jede Abfrage ihre eigene.
- **Sprache.** Deutsch oder Englisch, für die PDF und die E-Mail.
- **Empfänger.** Mitglieder der Organisation und Adressen außerhalb, wo die Organisation sie
  erlaubt (unten). Standardmäßig höchstens 20 je Bericht.

## So sehen die Dateien aus

Die PDF ist A4 quer: ein Deckblatt mit dem Dashboard, dem Zeitraum, den Werten der Variablen und
dem Zeitpunkt der Erstellung, danach eine Karte je Panel. Jedes Ergebnis behält seine Form,
und ein Panel mit mehreren Abfragen zeichnet alle, wie im Dashboard. Reihen tragen Namen und Farben
aus den Feldoptionen des Panels (Anzeigenamen, feste und freie Farben, Abweichungen,
Farbschemata):

| Ergebnis | In der PDF |
|---|---|
| Tabellenergebnis (frame) in einem Zeitreihen-Panel | Linien über die Zeit, bis zu 8 Reihen, mit Legende |
| … in einem Balkendiagramm-Panel | Balken je Kategorie, bis zu 24 Kategorien und 8 Reihen: die Balken jeder Abfrage nebeneinander oder gestapelt (normal oder auf 100 %), wie das Panel sie stapelt; Werte an ihren Balken, wo sie Platz haben |
| … in einem Kreisdiagramm-Panel | Ein Kreis oder Ring mit bis zu 20 Stücken aus jeder Abfrage, mit einer Legende der Werte und Anteile |
| … in einem Kennzahl-, Messuhr- oder Balkenanzeige-Panel | Der Wert, berechnet wie im Panel eingestellt (**Wert**), mit seiner Einheit |
| … in einem Tabellen-Panel | Die ersten 25 Zeilen, so viele Spalten, wie passen; bei mehreren Abfragen bis zu 3 Tabellen untereinander mit je weniger Zeilen |
| Dokumente | Die ersten Dokumente als eingerückter Baum, bis zu 40 Zeilen, in der eigenen Feldreihenfolge |
| Graph | Ein statisches Layout mit bis zu 150 Knoten und 2.000 Kanten, nach Label gefärbt |
| Trace | Ein Wasserfall mit bis zu 40 Spans in Baumreihenfolge: Dienst und Operation, Start und Dauer im Trace, Fehler in Rot |
| Text-Panel | Sein Text, wie ihn das Panel zeigt: Überschriften, Listen, fett und kursiv, Code, Zitate und Tabellen, mit den Werten der Variablen; von einem Link steht nur die Beschriftung da. Ein langer Text geht auf den nächsten Seiten weiter, bis zu 300 Zeilen |

Zahlen stehen da wie im Panel: ohne Einheit und ohne eingestellte Nachkommastellen mit bis zu sechs
davon, und eine ganze Zahl behält jede Stelle, auch wenn sie sehr groß ist. Die Achse eines Diagramms
hat nur die Stellen, die ihre Schritte brauchen.

Tabellen, Dokumente und Traces, die nicht auf eine Seite passen, gehen auf der nächsten weiter.
Was fehlt (weitere Zeilen, Reihen, Dokumente oder Knoten), steht unter dem Panel. Ein Panel-Typ,
den die PDF noch nicht zeichnet (Heatmap, Histogramm, Zustandsverlauf,
Statusverlauf, Plugin-Panels), zeigt einen Hinweis und seine Werte als Tabelle. Ein Panel, dessen
Ergebnis nicht zu seinem Typ passt (ein Dokumentergebnis in einem Zeitreihen-Panel), zeigt einen
Platzhalter mit dem Grund; Kalzit macht aus Dokumenten oder Graphen nie von selbst eine Tabelle.

CSV-Dateien enthalten nur Tabellenergebnisse, eine Datei je Ergebnis, geschrieben wie ein Export
(Semikolons und Dezimalkommas auf Deutsch, Kommas und Punkte auf Englisch). Mehrere Dateien kommen
als eine Zip-Datei. Ein Dokument-, Graph- oder Trace-Panel steht nur dann in den CSV-Dateien, wenn
es einen Schritt hat, der eine Tabelle daraus macht („In Tabelle projizieren“, ein Graph-Schritt mit
Tabellenergebnis oder „Spans als Tabelle“ (`spanTable`) bzw. „Traces als Tabelle“ (`traceTable`) bei Traces); sonst nennt die E-Mail es als
ausgelassen.

Mit **Alle Abfragen in einer CSV-Datei** schickt der Bericht eine `.csv` mit seinem Namen, egal wie viele
Abfragen er hat:

- Die Zeilen der Abfragen stehen untereinander, in der Reihenfolge der Panels und ihrer Abfragen.
- Die erste Spalte, `Abfrage`, nennt die Abfrage, aus der eine Zeile kommt (A, B, …). Hat der Bericht
  mehrere Panels, steht davor die Spalte `Panel` mit dem Titel des Panels; Panels mit gleichem Titel
  bekommen eine Nummer.
- Danach kommen die Spalten aller Abfragen. Spalten mit gleichem Namen sind eine Spalte; jeder Wert steht
  darin wie in seiner eigenen Abfrage, auch wenn die Typen verschieden sind. Hat eine Abfrage eine Spalte
  nicht, bleibt sie in ihren Zeilen leer. Eine Abfrage ohne Zeilen bringt nur ihre Spalten mit.
- Heißt eine Spalte der Daten schon `Abfrage` oder `Panel`, behält sie ihren Namen, und die vorangestellte
  bekommt eine Nummer (`Abfrage 2`).

Die eine Datei ist nicht komprimiert und braucht in der E-Mail mehr Platz als die Zip-Datei mit mehreren.
Ist sie größer, als eine E-Mail sein darf, schlägt der Lauf fehl wie bei jedem zu großen Bericht.

Werte, die keine genauen Rohwerte der Quelle sind (Mittelwerte je Stunde aus Zabbix, geschätzte Zahlen
aus Jira Cloud), sind gekennzeichnet wie auf dem Dashboard: in der PDF mit einer Zeile unter dem Panel,
bei CSV-Dateien im Text der E-Mail. In den Dateien selbst stehen nur die Werte.

## Läufe und Rechte

- Ein Bericht läuft mit den **aktuellen Rechten der Person, die ihn angelegt hat**, bei jedem Lauf
  geprüft: Sie muss noch aktives Mitglied mit `reports:write` sein, das Dashboard lesen können und
  für CSV-Dateien `data:export` haben. Es laufen nur die gespeicherten Abfragen des Dashboards.
  Einen Bericht zu bearbeiten ändert nicht, mit wessen Rechten er läuft.
- Fehlt eines dieser Rechte, ist der Bericht **ausgesetzt**, nicht gelöscht: Der Lauf wird als
  „ausgesetzt“ mit dem Grund aufgezeichnet, und der Bericht läuft zur ersten geplanten Zeit wieder,
  zu der das Recht zurück ist. Ausgesetzte und pausierte Zeiten werden nicht nachgeholt.
- Jedes Mitglied unter den Empfängern muss das Dashboard lesen können. Beim Speichern wird ein
  Mitglied ohne dieses Recht abgelehnt; ein Mitglied, das es später verliert, die Organisation
  verlässt oder gesperrt wird, bleibt bei den Läufen außen vor, und der Verlauf der Läufe zählt es.
- **Fehler.** Ein Lauf scheitert als Ganzes, wenn die Abfrage oder die Schritte eines Panels
  fehlschlagen, wenn die Ergebnisse der Panels größer sind, als ein Bericht halten darf (das
  Achtfache der größten E-Mail), wenn die Dateien größer sind als die größte erlaubte E-Mail
  (standardmäßig 10 MB, gezählt, wie sie in der E-Mail reisen), wenn das Rendern länger als eine
  Minute dauert, wenn der Mailserver nicht erreichbar ist oder jeden Empfänger ablehnt. Dann geht
  nichts an die Empfänger, auch kein Teil des Berichts. Kalzit versucht es nach fünf Minuten noch
  einmal; scheitert auch das, bekommt der Ersteller eine E-Mail mit dem Grund, höchstens eine je
  Bericht und Tag.
- Eine geplante Zeit, die verstrich, während kein Server lief, oder ein Lauf, der 15 Minuten nach
  seiner Zeit noch auf seinen Platz wartet, wird als „ausgelassen“ aufgezeichnet und nicht
  nachgeholt. Organisationen kommen reihum dran: Bis zu vier Berichte entstehen gleichzeitig, einer
  je Organisation.
- **Jetzt senden** stellt sofort einen Lauf in die Warteschlange, mit denselben Prüfungen.
- Läufe bleiben standardmäßig 90 Tage. Die Dateien werden nicht gespeichert: Jeder Lauf erzeugt
  sie neu.

## Adressen außerhalb der Organisation

Standardmäßig gehen Berichte nur an Mitglieder. Org-Admins schalten
`reports.allow_external_recipients` ein und können Adressen auf Mail-Domains beschränken
(`reports.external_domains`, zum Beispiel `example.com`). Externe Adressen brauchen außerdem die
öffentliche Adresse des Servers (`server.public_url`). Füge Mitglieder über ihr Konto hinzu. Für
die Adresse eines Mitglieds gelten bei jedem Lauf die Regeln für Mitglieder. Gehört sie der Person
nicht mehr, nimm sie aus dem Bericht und füge sie neu hinzu, wenn sie ihn als externe Adresse
bekommen soll. Ein Lauf zeigt, wie viele Empfänger ausgelassen wurden, nicht wer oder warum. Mitglieder
finden in der Mail einen Knopf zum Dashboard, wenn der Server eine öffentliche Adresse hat. Mails an externe
Adressen enthalten keinen Link zu Kalzit außer einer Abmeldung mit einem Klick (der Link unten und
die Abmelde-Schaltfläche von Mailprogrammen). Nach dem Abmelden bleibt die Adresse bei den Läufen
dieses Berichts außen vor. Abmelde-Links funktionieren weiter, nachdem der Secrets-Schlüssel
gewechselt wurde.

## Rechte

| Recht | Rollen | Erlaubt |
|---|---|---|
| `reports:read` | Bearbeiter, Admin, Eigentümer | Berichte und ihre Läufe sehen |
| `reports:write` | Bearbeiter, Admin, Eigentümer | Anlegen, ändern, löschen, jetzt senden und die Vorschau |

Betrachter bekommen Berichte, sehen oder legen sie aber nicht an. Berichte zu Dashboards, die du
nicht lesen kannst, erscheinen bei dir nicht. Anlegen, Ändern und Löschen eines Berichts und jedes
„Jetzt senden“ stehen im Audit-Log, ohne Adressen.

## Einstellungen

| Servereinstellung | Standard | Was sie bewirkt |
|---|---|---|
| `reports.enabled` | an | Aus: Berichte bleiben erhalten, laufen aber nicht und werden nicht gesendet |
| `reports.max_reports_per_org` | 100 | Berichte, die eine Organisation haben darf |
| `reports.max_runs_per_org_hour` | 60 | Läufe, die eine Organisation je Stunde starten darf; weitere geplante Läufe werden als ausgelassen aufgezeichnet |
| `reports.max_recipients` | 20 | Empfänger je Bericht |
| `reports.max_attachment_bytes` | 10 MB | Wie groß die Dateien einer E-Mail zusammen höchstens sein dürfen |
| `reports.history_retention_days` | 90 | Wie lange Läufe bleiben |

Einstellungen der Organisation: `reports.org_enabled` (an; eine Organisation darf Berichte nur
ausschalten), `reports.allow_external_recipients` (aus) und `reports.external_domains` (leer:
jede Domain). Ein Mailserver muss eingerichtet sein (Verwaltung > Server > E-Mail).

## API

| Methode und Pfad | Recht | Was |
|---|---|---|
| `GET /api/orgs/{orgId}/reports` | `reports:read` | Die Berichte, neueste zuerst (`Page<Report>`) |
| `POST /api/orgs/{orgId}/reports` | `reports:write` | Anlegen (`ReportInput`); antwortet mit `201` und dem Bericht |
| `GET /api/orgs/{orgId}/reports/status` | `reports:read` | An oder aus, Mailserver eingerichtet, externe Adressen, Grenzen |
| `POST /api/orgs/{orgId}/reports/preview` | `reports:write` | Ein Entwurf (`ReportInput`) als PDF, mit deinen eigenen Rechten; nichts wird gespeichert oder gesendet; fehlschlagende Panels zeigen ihren Grund |
| `GET /api/orgs/{orgId}/reports/{reportId}` | `reports:read` | Ein Bericht |
| `PUT /api/orgs/{orgId}/reports/{reportId}` | `reports:write` | Ändern, mit der `version`, von der es ausging (sonst `409 version_conflict`) |
| `DELETE /api/orgs/{orgId}/reports/{reportId}` | `reports:write` | Löschen, mit seinen Läufen |
| `POST /api/orgs/{orgId}/reports/{reportId}/send` | `reports:write` | Jetzt senden; antwortet mit `202` und dem eingereihten Lauf |
| `POST /api/orgs/{orgId}/reports/{reportId}/pause`, `.../resume` | `reports:write` | Pausieren oder fortsetzen, mit `{ "version" }`. Pausieren geht immer; beim Fortsetzen wird der Bericht geprüft wie bei einer Änderung |
| `GET /api/orgs/{orgId}/reports/{reportId}/runs` | `reports:read` | Die Läufe, neueste zuerst (`Page<ReportRun>`) |
| `GET`, `POST /api/reports/unsubscribe/{token}` | öffentlich | Die Abmeldeseite und die Abmeldung mit einem Klick |

Ein Bericht als Body:

```json
{
  "name": "Lager wöchentlich",
  "dashboardId": "0192...",
  "panelIds": ["p1", "p4"],
  "timeRange": { "from": "now-1w/w", "to": "now-1w/w" },
  "variables": { "region": "nord" },
  "schedule": { "kind": "weekly", "time": "07:00", "weekdays": ["mon"] },
  "timeZone": "Europe/Berlin",
  "formats": ["pdf", "csv"],
  "csvOneFile": true,
  "language": "de",
  "recipients": [{ "userId": "0192..." }, { "email": "partner@example.com" }],
  "paused": false
}
```

`csvOneFile` schreibt alle Abfragen in eine CSV-Datei; ohne die Angabe hat jede ihre eigene.

Zeitpläne: `{"kind": "daily", "time": "08:00"}`, `{"kind": "weekly", "time": "08:00", "weekdays":
["mon", "fri"]}`, `{"kind": "monthly", "time": "06:00", "day": 1}`, `{"kind": "cron",
"expression": "30 7 * * 1-5"}`. Status der Läufe: `queued`, `running`, `ok`, `partial` (einige
Empfänger ausgelassen), `failed`, `suspended`, `skipped`. Fehler tragen einen Grund wie
`reports.recipient_no_access`, `reports.external_not_allowed`, `reports.schedule_too_frequent`,
`reports.creator_no_dashboard` oder `reports.attachment_too_large`.
