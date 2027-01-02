[English](../administration.md) | Deutsch

# Verwaltung

Organisationen, Mitglieder, Teams, Rollen, das Audit-Log, Server-Einstellungen und Updates. Jeder Bereich erscheint nur für Personen, die ihn öffnen dürfen. API: [access](../../api/access.md),
[settings and dashboards](../../api/settings-dashboards.md) und [updates](../../api/updates.md).

**Verwaltung** in der Gruppe **Organisation** der Seitenleiste hat zwei Ebenen: **Organisation**
(für die Organisation, in der du arbeitest, `/admin/org/<abschnitt>`) und **Server** (für
Server-Admins, `/admin/server/<abschnitt>`). Deine eigenen Einstellungen stehen unter **Konto**
(`/account/<abschnitt>`), das sich über das Kontomenü unten in der Seitenleiste öffnet.

- Organisation: **Mitglieder**, **Teams**, **Rollen**, **Dienstkonten**, **Allgemein**,
  **Teilen**, **Alerting**, **Berichte**, **KI**, **Graph**, **Plugins**, **Apps**, **Freigaben**
  ([Teilen](sharing.md)), **Provisioning** ([Provisioning als Code](provisioning.md)),
  **Audit-Log** und **Nutzung**.
- Server: **Benutzer**, **Organisationen**, die Server-Einstellungen (siehe
  [Einstellungen](#einstellungen)), **Updates**, **Instanzen**
  ([mehrere Server](../../operations/de/high-availability.md)), **Audit-Log**, **Nutzung**,
  **Export und Import** und **Über Kalzit**.

## Dein Konto

Öffne deinen Namen unten in der Seitenleiste, dann **Dein Konto** (öffnet **Konto** >
**Profil und Sprache**):

- **Profilbild** (wenn der Server Bilder erlaubt): **Bild hochladen** nimmt eine Datei als PNG, JPEG
  oder WebP, dann wählst du den runden Ausschnitt: mit Ziehen, mit dem Schieberegler oder mit den
  Pfeiltasten, **Bild auf** und **Bild ab**. Oder du nimmst unter **Oder wähle eins von unseren** eines
  der eigenen Bilder von Kalzit, Mineralien und Tiere. Es gilt sofort, mit Rückgängig; **Entfernen** bringt deine
  Initialen zurück oder das Bild deines Anmeldedienstes. Kalzit behält nur eine kleine Kopie, in
  der eigenen Datenbank.
- **Profil**: dein Name und deine **Aufgabe**, ein kurzer Satz, den andere sehen, wenn sie auf dein
  Bild zeigen (beide gelten, sobald du das Feld verlässt, mit Rückgängig); die E-Mail-Adresse ändert
  ein Server-Admin.
- **Sprache und Region**: **Sprache**, **Regionales Format**, **Zeitzone** (für Achsen, Tabellen
  und Zeitpläne) und **Woche beginnt am**. Ein eigenes regionales Format ist als geändert
  markiert, nennt die Vorgabe deiner Organisation und hat **Zurücksetzen**.
- **Passwort**: **Aktuelles Passwort**, **Neues Passwort**, **Neues Passwort wiederholen**. Eine
  Änderung meldet dich überall sonst ab.
- **Sitzungen**: Browser, in denen du angemeldet bist, **Diese Sitzung beenden** und **Überall sonst
  abmelden…**.
- **Deine Rechte**: was deine Rolle in der aktuellen Organisation erlaubt.
- **Deine Teams**: die Teams, zu denen du in der aktuellen Organisation gehörst, mit deiner Rolle in
  jedem (Mitglied oder Team-Admin). Nur lesbar; Teams verwalten Admins und Team-Admins.
- **Deine Organisationen**: die Organisationen, zu denen du gehörst; **Verlassen…** nimmt dich aus
  einer heraus.
- **Einstellungen für dich**: **Darstellung** (Modus System, Hell, Dunkel oder Hoher Kontrast,
  mit einer hellen Variante Hell, Papier oder Kalzit und einer dunklen Variante Dunkel, Graphit
  oder Nacht), **Start-Dashboard** und **Tipps** (mit **Alle Tipps wieder anzeigen**). Sie und
  Sprache und Region gelten sofort, lassen sich rückgängig machen und begleiten dich in jeden
  Browser.
- **Regionales Format** bestimmt, wie Datum und Uhrzeit geschrieben werden, unabhängig von der
  Sprache: **Wie der Browser** (Standard), **ISO 8601** (2026-12-05 14:30), **Deutsch**
  (05.12.2026), **Englisch, UK** (05/12/2026) oder **Englisch, USA** (12/05/2026). Alle Daten und
  Zeiten folgen ihm: Hover und Achsen in Diagrammen, Tabellen, die Zeitleiste im Graphen, Listen,
  Anmerkungen und Audit-Logs. Monats- und Wochentagsnamen bleiben in deiner Sprache, so kann die
  englische Oberfläche 05.12.2026 oder 2026-12-05 schreiben. Bleibt es bei **Standard**, gilt das
  Format deiner Organisation.

![Sitzungen des angemeldeten Kontos](../../screenshots/account.png)

## Organisationen

Ein Server kann mehrere Organisationen enthalten. Server-Admins legen sie unter **Verwaltung** > **Server** >
**Organisationen** an und benennen sie um (**Neue Organisation…**, mit einem ersten Eigentümer, der
sie verwaltet). Die Liste sucht, filtert (**Meine**, **Nahe am Kontingent**, **Im Papierkorb**) und
sortiert. Jede Organisation öffnet sich mit einer Übersicht und den Reitern **Mitglieder**, **Teams**,
**Rollen**, **Einstellungen**, **Kontingente** und **Audit-Log**. Die Organisationskarte oben in
der Seitenleiste wechselt zwischen den Organisationen, zu denen du gehörst.

Server-Admins arbeiten in jeder Organisation mit vollem Zugriff, ohne ihr beizutreten, sobald ihre
Sitzung einen bestätigten zweiten Faktor hat: **Alle Organisationen** in der Organisationskarte
öffnet jede davon, ein Band sagt, wenn du dort kein Mitglied bist, und was du dort tust, steht im
Audit-Log dieser Organisation, markiert als Handlung eines Server-Admins.

Eigentümer und Server-Admins können eine Organisation löschen: Namen eingeben und mit deinem
zweiten Faktor bestätigen (hast du keinen, mit deinem Passwort). Sie liegt 30 Tage im Papierkorb
(**Verwaltung** > **Server** > **Regeln für Konten**), wo niemand sie erreicht; Server-Admins stellen sie
unter **Im Papierkorb** wieder her. Kontingente für Mitglieder, Dashboards, Datenquellen,
Dienstkonten und Tokens stehen unter **Verwaltung** > **Server** > **Kontingente** und je Organisation; eine
Organisation kann ihre nur senken.

## Mitglieder

**Mitglieder** listet die Personen der Organisation und ihre Rollen.

![Mitglieder einer Organisation mit ihren Rollen](../../screenshots/admin-members.png)

- **Einladen** lädt Personen per E-Mail-Adresse ein, mit einer Rolle und, wenn du Teams ändern
  darfst, einem Team (siehe „Einladungen“ unten). Braucht das Recht `users:invite` (Admins und
  Eigentümer).
- **Mitglied hinzufügen…** fügt ein bestehendes Konto per E-Mail-Adresse und Rolle hinzu. Die Person
  braucht ein Konto auf diesem Server; ein Server-Admin legt Konten unter **Benutzer** an.
- Ändere eine Rolle in der Liste; **Entfernen…** nimmt ein Mitglied aus der Organisation (sein Konto
  bleibt, und es verliert sofort den Zugriff).
- Eine Organisation behält immer mindestens einen Eigentümer. Du kannst eine Rolle nur vergeben und
  ein Mitglied nur ändern oder entfernen, wenn du dessen Rechte selbst hast.
- Das Menü eines Mitglieds (**Mehr zu …**) hat **Passwort-Link senden**: Das Mitglied bekommt
  dieselbe E-Mail wie mit **Passwort vergessen?**. Dafür braucht Kalzit einen Mailserver.
  **Profilbild entfernen…** nimmt ein Bild weg, das nicht gezeigt werden soll; die Person liest das
  in ihrem Konto.
- Die Liste zeigt, woher jede Mitgliedschaft kommt (eine Einladung, von Hand hinzugefügt, SCIM
  oder eine Gruppe eines Anbieters), und markiert Server-Admins und technische Konten
  (**Technisch**). **Mit Entfernten** listet von Hand entfernte Personen, die noch in einer Gruppe
  eines Anbieters sind, mit **Wieder aufnehmen**.
- Bearbeiter lesen die Mitgliederliste und die Teams auf eigenen Seiten, nur lesend, über
  **Mitglieder** in der Hauptnavigation; Betrachter sehen die Teams und die Namen der Mitglieder
  ihrer eigenen Teams.

### Einladungen

**Einladen** nimmt eine oder mehrere E-Mail-Adressen (getrennt durch Komma, Leerzeichen oder
Eingabe), eine Rolle und optional ein Team. Jeder Einladungslink gilt sieben Tage lang und nur einmal.

- Mit einem Mailserver (Verwaltung > Server > E-Mail) schickt Kalzit jeder Person eine E-Mail in ihrer
  Sprache (oder der Standardsprache des Servers) mit dem Link; nichts darin verfolgt, wer sie liest.
- Ohne Mailserver zeigt **Einladung erstellt** jeden Link, damit du ihn selbst weitergibst, zum
  Beispiel in einem Chat.
- Die Liste **Einladungen** neben den Mitgliedern zeigt jede Einladung, die noch nicht angenommen ist:
  Rolle und Team, wer eingeladen hat, bis wann sie gilt und wie ihre E-Mail ankam (**Zugestellt** oder
  **Abgewiesen** mit der Antwort des Mailservers). **Link kopieren** kopiert einen offenen Link
  erneut; **Erneut senden** erzeugt einen neuen Link (der alte funktioniert nicht mehr) und startet
  die sieben Tage neu; **Widerrufen** zieht sie zurück. Bei abgelaufenen Einladungen kannst du die Person erneut einladen oder die Einladung entfernen.
- Links zeigen auf die öffentliche Adresse des Servers (`server.public_url` in `kalzit.toml` oder
  `KALZIT_SERVER_PUBLIC_URL`); ohne sie erzeugt Kalzit keine Links und sagt das.
- Jede Einladung, jedes erneute Senden, jeder Widerruf, jeder kopierte Link, jede abgewiesene E-Mail
  und jede Annahme steht im Audit-Log; die Links selbst nie.

## Teams

**Teams** fassen Mitglieder zusammen, die Rollen und Zugriff gemeinsam erhalten.

- **Neues Team…**, umbenennen und löschen. Ein Teammitglied ist **Mitglied** oder **Team-Admin** (darf
  Mitglieder dieses Teams hinzufügen und entfernen).
- Die Seite eines Teams hat **Team-Bereich öffnen** und eine Karte **Einstellungen**: Name,
  **Kontakt-E-Mail** sowie **Start-Dashboard** und **Zeitzone** für Mitglieder, die selbst keine
  gewählt haben.
- **Team-Rollen**: Jedes Mitglied bekommt die Rechte dieser Rollen zusätzlich zu seinen eigenen
  (höchstens 20; nie die Eigentümer-Rolle).
- Teams können wie einzelne Benutzer Zugriff auf Ordner, Dashboards und Datenquellen bekommen.
- Ein Team kann **Team-Bereiche**, Ordner und Dashboards besitzen (siehe
  [Dashboards](dashboards.md#team-bereiche-und-eigentümer-teams)). Mitglieder zu so einem Team
  hinzufügen dürfen seine Team-Admins und Admins; tut es ein Admin, steht das im Audit-Log.
- Beim Löschen eines Teams fragt Kalzit, wer übernimmt, was ihm gehört: ein anderes Team oder die
  Organisation. Geht es an die Organisation, bleiben Inhalte mit „Nur Team“ für alle außer Admins und Personen mit eigenem Zugriff verborgen, bis ein Admin anders entscheidet.

## Rollen und Rechte

**Rollen** sind Sätze von Rechten. Die eingebauten Rollen lassen sich nicht ändern:

| Rolle | Darf |
|---|---|
| Betrachter | Dashboards, Ordner und Auswertungen öffnen und ihre Daten über die gespeicherten Abfragen sehen; Alert-Zustände und Teams sehen |
| Bearbeiter | Alles, was ein Betrachter darf, und zusätzlich Dashboards anlegen, ändern, löschen und teilen, Ordner verwalten, eigene Abfragen in Explore ausführen und Datenquellen lesen, Auswertungen speichern, Daten exportieren, Anmerkungen setzen, Alert-Regeln und Stummschaltungen schreiben, Berichte anlegen, Mitglieder sehen |
| Admin | Alles außer die Organisation löschen und API-Tokens Rechte ändern lassen (`rights:automate`) |
| Eigentümer | Alles |

Eigene Rollen (**Neue Rolle**) kombinieren Rechte so, wie du sie brauchst, gruppiert als Dashboards
und Ordner, Datenquellen und Auswertungen, Alerting, Berichte, Personen und Rollen, Organisation
und Weitere. Beispiele
für Rechte: `dashboards:read`, `dashboards:write`, `dashboards:share`, `folders:permissions`,
`datasources:query`, `datasources:write`, `data:export`, `annotations:write`, `audit:read`,
`settings:write`. Du kannst nur Rechte vergeben, die du selbst hast, und die Rechte, die nur
Eigentümer haben, können nicht Teil einer eigenen Rolle sein. Eine Rolle, die noch an Mitglieder vergeben ist, lässt sich nicht löschen.

Über Rollen hinaus gibt **Zugriff…** an einem Ordner, Dashboard oder einer Datenquelle Benutzern,
Teams oder Rollen **Darf ansehen / Darf bearbeiten / Darf verwalten** (Datenquellen: **Darf abfragen
/ Darf bearbeiten / Darf verwalten**). Ein Ordner, der als **Eingeschränkt** markiert ist, verbirgt
sich und alles darin vor allen ohne Zugriff; der nächste eingeschränkte Ordner über einer Ressource
entscheidet. Für alle anderen existiert er nicht („nicht gefunden“).

Jede Anfrage wird auf dem Server für jede Ressource geprüft.

## Dienstkonten

**Dienstkonten** sind Konten für Skripte und andere Systeme, jedes mit einer Rolle in dieser
Organisation (nie der Eigentümer-Rolle). **Dienstkonto erstellen**, dann **Token erstellen**: Ein
Token wird einmal angezeigt, läuft nach 90 Tagen ab, wenn du nicht 1 bis 365 Tage wählst, und
lässt sich auf **Erlaubte IPs** beschränken. **Sperren** hält alle Tokens eines Dienstkontos sofort
an; **Widerrufen** beendet ein Token. Ein Token ändert Mitglieder, Rollen, Teams, Zugriffe,
Einladungen, den Eigentümer eines Ordners, Dashboards oder einer Analyse und ob ein Ordner
eingeschränkt ist, und verschiebt Inhalte in einen eingeschränkten Ordner oder Team-Bereich oder
heraus nur, wenn die Rolle des Dienstkontos das Recht hat, Rechte zu automatisieren
(`rights:automate`, standardmäßig nur Eigentümer). Die Seite braucht `serviceaccounts:write`
(Admins und Eigentümer). Tokens nutzen [Provisioning](provisioning.md), das
[TypeScript-SDK](sdk-typescript.md) und das [Go-SDK](sdk-go.md).

## Audit-Log

Das **Audit-Log** beantwortet, wer was wann in der Organisation geändert hat: Anmeldungen,
Änderungen an Dashboards, Ordnern, Datenquellen, Mitgliedern, Rollen, Einstellungen, Exporte und
mehr. Filtere nach **Person**, **Aktion** oder Bereich und einem Zeitraum; blättere mit **Neuere**
und **Ältere**. Ereignisse zu eingeschränkten Ordnern, die du nicht sehen kannst, fehlen. Ereignisse
werden nach der Aufbewahrungszeit gelöscht (standardmäßig 365 Tage, Einstellung
`audit.retention_days`). Server-Admins haben außerdem ein serverweites Audit-Log unter **Server**.

**Exportieren…** oben auf der Seite (in den Details einer Organisation am Ende der Filterzeile)
speichert jedes Ereignis, das zu den Filtern passt, nicht nur die Seite, die du siehst, als **CSV** (für Excel und andere Tabellenkalkulationen, mit deutschen oder
englischen Trennzeichen) oder **JSON**. Zeiten sind in UTC; Text, den eine Tabellenkalkulation als
Formel lesen würde, bekommt ein führendes `'`. Exportieren braucht dasselbe Recht wie das Lesen des
Logs, und jeder Export steht selbst im Log (**Audit-Log exportiert**, mit dem Format, den Filtern und
der Zahl der Ereignisse). Eine Datei enthält höchstens 100.000 Ereignisse; für mehr wähle einen
kürzeren Zeitraum oder einen Filter.

## Nutzung

**Verwaltung** > **Organisation** > **Nutzung** zeigt, wie deine Organisation Kalzit nutzt, für die letzten 24 Stunden,
7, 30 oder 90 Tage:

- **Summen im Zeitraum**: Dashboard-Aufrufe, Panel-Läufe (Laden und Live-Aktualisierungen), Abfragen
  an Datenquellen, der Anteil fehlgeschlagener Abfragen und der Antworten aus dem Abfrage-Cache,
  und ein **Trend** je Stunde oder Tag.
- **Meistgesehene Dashboards**, **Langsamste Panels** (Median und 95. Perzentil ihrer Laufzeit),
  **Fehleranfällige Panels** (nach dem Anteil fehlgeschlagener Läufe) und **Datenquellen** mit ihren
  Abfragen, Fehlern (Zeitüberschreitungen, abgelehnt, Fehler der Quelle), Laufzeiten und
  Cache-Trefferquote. Jeder Eintrag verlinkt auf sein Dashboard, Panel oder seine Datenquelle.
- **Ungenutzte Dashboards**: Dashboards, die in den letzten 30 oder 90 Tagen niemand geöffnet hat,
  nie geöffnete zuerst.

Admins und Eigentümer der Organisation (alle mit dem Recht für das Audit-Log) finden die Seite in
den Bereichen der Organisation und sehen ihre Organisation. Server-Admins finden sie unter
**Server** und wählen eine Organisation oder **Alle Organisationen**; Zeilen einer anderen als der
aktuellen Organisation nennen sie und verlinken nicht. Betrachter und Bearbeiter sehen die Seite
nicht.

**Datenschutz**: Kalzit zählt nur je Dashboard, Panel und Datenquelle und je Stunde, nie je Person.
Es speichert zu diesen Zählern keinen Benutzer, keine Sitzung und keine Adresse, also kann niemand,
auch kein Server-Admin, daraus ablesen, wer was geöffnet oder abgefragt hat. Die Zähler werden
standardmäßig 90 Tage aufbewahrt. Unter **Verwaltung** > **Server** > **Speicher und Aufbewahrung** schalten
Server-Admins **Nutzung aufzeichnen** aus (sofort, mit Rückgängig) und setzen **Aufbewahrung der
Nutzung (Tage)** (1 bis 90). Details: [usage insights API](../../api/usage.md).

## Benutzer (Server-Admins)

**Verwaltung** > **Server** > **Benutzer** listet jedes Konto auf dem Server: Benutzer anlegen, umbenennen, ein
Passwort setzen, einen Benutzer zum Server-Admin machen, **Sperren** und entsperren (ein gesperrter
Benutzer wird abgemeldet und kann sich nicht anmelden). Der letzte Server-Admin und der letzte
Eigentümer, der sich anmelden kann, sind geschützt.

Die Liste sucht und filtert (**Server-Admins**, **Gesperrt**, **Ohne Organisation**, **Seit 90 Tagen
nicht aktiv**, Anmeldung mit Passwort oder über einen Anbieter) und zeigt je Konto Organisationen,
letzte Aktivität, Anmeldung und zweiten Faktor. Jedes Konto hat eine Seite mit seinen
Organisationen und Sitzungen: es einer Organisation hinzufügen, seine Sitzungen beenden, seine
E-Mail-Adresse ändern (die Person bestätigt die neue über einen Link, 24 Stunden gültig; bis dahin
gilt die alte), es als **Technisches Konto** markieren oder **Konto löschen** (E-Mail-Adresse
eintippen und je Organisation wählen, wer seine Inhalte übernimmt). Jemanden zum Server-Admin
machen, einen Server-Admin anlegen und das Passwort einer anderen Person setzen verlangen deinen
zweiten Faktor, bestätigt in den letzten 10 Minuten. Neue Konten, die ein Server-Admin anlegt,
kommen in die Organisation und Rolle aus **Verwaltung** > **Server** > **Regeln für Konten**.

## Einstellungen

Die Einstellungen sind Abschnitte der **Verwaltung** (für den **Server** und deine
**Organisation**) und des **Kontos** (persönlich), mit einem Feld **Einstellung suchen**, das eine
Einstellung über ihren deutschen oder englischen Namen, ihre Beschreibung oder ihren Schlüssel
findet und zu ihr springt; jeder Abschnitt und jede Einstellung hat eine eigene Adresse.

- Änderungen gelten sofort und lassen sich rückgängig machen.
- Werte aus `kalzit.toml` oder der Umgebung erscheinen als **gesperrt** mit ihrer Quelle: Das
  Steuerelement ist abgeschaltet, eine Zeile mit einem Schloss sagt, wo der Wert gesetzt ist, und
  es gibt nichts rückgängig zu machen. Adressen der Listener, TLS, vertrauenswürdige Reverse
  Proxys, Sitzungen, Grenzen der Anmeldung und Log-Einstellungen sind hier nur lesbar (der
  ausgehende Proxy nicht): Sie werden nur in `kalzit.toml` oder der Umgebung gesetzt, damit ein
  falscher Wert dich nie aussperren kann.
- Ein langer Wert in einer Liste (zum Beispiel eine Zeitzone) endet mit „…“, wenn die Liste
  geschlossen ist; zeige darauf, um ihn ganz zu lesen.
- **Verwaltung** > **Server**: Anmeldung (OpenID Connect, SAML, LDAP, Anmeldung mit Passwort und
  der zweite Faktor), Registrierung, Sitzungen und Sicherheit, Regeln für Konten, Allgemein,
  Darstellung und Marke, Netzwerk und HTTPS, Ausgehende Verbindungen ([HTTPS](https.md),
  [Reverse Proxy](reverse-proxy.md)), CORS, E-Mail, Datenquellen und Ziele, Graph, Karte, Teilen,
  Zusammenarbeit, Alerting, Berichte, KI ([KI](ai.md)), Plugins ([Plugins](plugins.md)), Speicher und
  Aufbewahrung, Kontingente, Sicherungen ([Sichern und wiederherstellen](backup.md)), Updates,
  Export und Import und Über Kalzit. **Verwaltung** > **Organisation**: Allgemein, Teilen,
  Zusammenarbeit, Alerting, Berichte, KI, Graph, Plugins und Apps. **Konto**: Profil und Sprache, Anmeldung und
  Sicherheit ([Anmeldung und Sicherheit](account-security.md)), Tastenkürzel und Meine Freigaben.

![Verwaltung > Server > Darstellung und Marke](../../screenshots/settings-dark.png)

### E-Mail (Mailserver)

**Verwaltung** > **Server** > **E-Mail** legt den Mailserver fest, mit dem Kalzit Einladungen und
Passwort-Links verschickt. Ohne ihn erscheinen Einladungen als Links zum Kopieren, und Admins setzen
Passwörter unter **Benutzer**.

- **Mailserver einrichten**, dann **Server** (Host und Port), **Verschlüsselung** (STARTTLS,
  meist Port 587, TLS, meist Port 465, oder **Keine Verschlüsselung**, meist Port 25),
  **Benutzer** und **Passwort**, wenn der Server eine Anmeldung verlangt, **Absendername**,
  **Absenderadresse** und optional **Antwort an** eingeben.
- **Keine Verschlüsselung** ist einfaches SMTP, zum Beispiel zu einem internen Mail-Relay in
  deinem Netz; Kalzit wechselt dort nie zu STARTTLS. Mails und die Serveradresse gehen
  unverschlüsselt durchs Netz, mit Benutzer auch das Passwort; die Seite sagt das neben der Wahl.
  Nimm das nur für ein vertrauenswürdiges Relay in deinem eigenen Netz.
- Die Felder hängen voneinander ab, darum werden sie zusammen gespeichert: **Testmail senden**
  schickt eine E-Mail mit den Werten im Formular und zeigt, was der Server geantwortet hat, wie lange
  es gedauert hat, die TLS-Version und bis wann sein Zertifikat gilt. **Speichern** wartet auf eine
  erfolgreiche Testmail mit diesen Werten und prüft dann Verbindung und Anmeldung noch einmal; ein
  Problem erscheint an seinem Feld (zum Beispiel „535: sign-in refused“ bei Passwort oder „port
  465 speaks TLS directly“ bei Port). Bis dahin gelten die bisherigen Einstellungen.
- Das Passwort wird mit dem Secrets-Schlüssel verschlüsselt gespeichert und nie wieder angezeigt;
  lass das Feld leer, um es zu behalten. Ein anderer Server oder Benutzer braucht das Passwort
  erneut.
- Der Mailserver ist ein Ziel wie eine Datenquelle: Die erlaubten Ziele gelten, und
  Metadatenadressen sowie Kalzits eigene Adresse und Datenbank werden abgelehnt. Mit STARTTLS oder
  TLS gehen Zugangsdaten nur über TLS, und dem Zertifikat des Servers muss der Computer vertrauen,
  auf dem Kalzit läuft.
- `[smtp]` in `kalzit.toml` oder `KALZIT_SMTP_HOST`, `KALZIT_SMTP_PORT`, `KALZIT_SMTP_SECURITY`,
  `KALZIT_SMTP_USERNAME`, `KALZIT_SMTP_PASSWORD`, `KALZIT_SMTP_FROM_NAME`,
  `KALZIT_SMTP_FROM_ADDRESS` und `KALZIT_SMTP_REPLY_TO` legen den Mailserver stattdessen fest; dann
  zeigt die Seite ihn nur lesbar mit seiner Quelle, und die Testmail funktioniert trotzdem. Gib das
  Passwort lieber in der Umgebung an als in der Datei. `security = "none"` ist dort dasselbe
  einfache SMTP wie **Keine Verschlüsselung** auf der Seite.
- **Mailserver entfernen** kehrt zu Links zum Kopieren zurück. Jede Änderung steht im Audit-Log.

### Darstellung und Marke

Über geprüfte Optionen, nie eigenes CSS: **Standard-Modus** mit einer hellen und einer dunklen
Standard-Variante, **Akzentfarbe** (acht geprüfte
Farben oder **Eigene…** als `#rrggbb`, wenn ihr Kontrast hoch genug ist: 3:1 gegen den hellen und den dunklen Hintergrund und 4,5:1 für die Beschriftung), **Produktname**, **Logo** (PNG, JPEG oder WebP,
höchstens 256 KiB; in der Seitenleiste, auf der Anmeldeseite und als Symbol im Browser-Tab;
Hochladen, Ersetzen und Entfernen lassen sich rückgängig machen), Dichte (Kompakt, Ausgewogen,
Großzügig), Schriftgröße, Startseite, Zeitzone, erster Wochentag und regionales Format, mit einer
Live-Vorschau. Eine Organisation kann eigene Akzentfarbe, Dichte, Schriftgröße, Startseite,
Zeitzone, ersten Wochentag und regionales Format setzen oder dem Server folgen (**Wie der Server**);
das ändern nur Org-Admins, und jede Person kann auf der Kontoseite trotzdem ihr eigenes
Format wählen.

### Anmeldeseite

**Verwaltung > Server > Anmeldeseite** gestaltet die Seiten vor der Anmeldung, mit einer Vorschau
daneben (auf dem Telefon hinter **Vorschau zeigen**). Jede Änderung gilt sofort und lässt sich
rückgängig machen. Alles hier ist öffentlich sichtbar.

- **Bild und Farben**: ein eigenes Bild (PNG, JPEG oder WebP bis 2 MB und 4.096 Pixel je Kante) mit
  Schwerpunkt und Abdunkeln, dazu Akzentfarbe und hell oder dunkel nur für diese Seiten. Das Bild
  liegt in Kalzits Datenbank; Ort, Kamera und andere Angaben in der Datei werden entfernt. Eine
  Farbe mit zu wenig Kontrast nimmt Kalzit nicht an.
- **Aufbau**: Formular links, mittig oder rechts; Bild daneben, dahinter oder gar nicht; Größe und
  Platz des Logos.
- **Inhalt und Links**: Impressum, Datenschutz, Support und bis zu zwei eigene Links im Fuß, bis zu
  fünf eigene Textseiten, eine Ankündigung mit Ende (höchstens 90 Tage) und die Texte auf Deutsch
  und Englisch. Fehlt ein Text in einer Sprache, zeigt die Seite den in der anderen. **Begrüßungstext**
  (bis zu 280 Zeichen) und **Hinweis** (bis zu 2.000) können fett, kursiv und Links enthalten.
- **Anmeldewege**: Reihenfolge, Beschriftung und was auf der Seite steht. Einen Weg nicht zu zeigen
  ist kein Schutz: Wer die Adresse kennt, meldet sich weiter damit an. Abschalten geht unter
  **Anmeldung**. Der letzte Weg lässt sich nicht entfernen, und `/anmelden/lokal` ist immer
  erreichbar ([wenn die Anmeldung nicht geht](account-security.md)).

Gehst du auf Version 0.9.1 zurück, zeigt sie wieder ihre eigene Anmeldeseite mit allen Wegen und
deinem Text in der Standardsprache; deine Gestaltung bleibt gespeichert.

Auf Bildschirmen ab 1024 px Breite steht neben dem Anmeldeformular eine Fläche mit einem Bild: ein
Kalzit-Kristall mit den Linien einer Tabelle, eines Dokuments und eines Graphen. Hinter dem
Kristall sind sie blass, in ihm deutlich und doppelt, so wie Kalzit alles doppelt zeigt, was
hinter ihm liegt. Das Bild ist in der Textfarbe des Themes gezeichnet, steht still und gehört zu
Kalzit selbst; es wird nichts von außen geladen. Nach einer gelungenen Anmeldung läuft einmal ein
Licht über die Kanten des Kristalls; ist im Betriebssystem weniger Bewegung eingestellt, bewegt
sich nichts. **Bild neben dem Anmeldeformular** schaltet das Bild ab; die Fläche bleibt dann leer
und zeigt nur deinen Hinweis oder die Zeile zum Produkt. Die Änderung gilt sofort und lässt sich
rückgängig machen. Auf einem Server mit eigenem Produktnamen oder Logo ist das Bild blasser
gezeichnet. Schmale Bildschirme, die Darstellung „Hoher Kontrast“ und die erzwungenen Farben des
Betriebssystems zeigen es nie.

### Zusammenarbeit

**Verwaltung** > **Server** > **Zusammenarbeit** legt fest, was Menschen voneinander sehen. Alles
ist aus, bis ein Server-Admin es einschaltet.

- **Eigene Profilbilder erlauben**: Jede Person kann ein Bild von sich hochladen. Aus heißt: Kalzit
  zeigt überall die Initialen; gespeicherte Bilder bleiben erhalten.
- **Bild vom Anmeldedienst übernehmen**: Der Server holt es, wenn sich eine Person über OpenID
  Connect, SAML oder LDAP anmeldet. Ein selbst hochgeladenes Bild geht vor.
- **Größte Bilddatei**: 100 kB bis 20 MB.
- **Anwesenheit zeigen**: Im Kopf eines Dashboards steht, wer es gerade offen hat
  ([Wer gerade da ist](dashboards.md#wer-gerade-da-ist)). Kalzit speichert davon nichts.
- **Untätig nach (Minuten)**: So lange nach der letzten Eingabe gilt eine Person als untätig.
- **Live-Verbindungen**: So viele hält ein Server gleichzeitig, alle Personen zusammen. Jedes Fenster
  mit einem offenen Dashboard braucht eine, solange Anwesenheit an ist; weitere Fenster arbeiten
  ohne Anwesenheit und ohne Live-Aktualisierung.

- **Kommentare**: Dashboards und einzelne Panels lassen sich kommentieren
  ([Kommentare](dashboards.md#kommentare)). Aus heißt: Kommentare bleiben gespeichert und werden nicht
  gezeigt.
- **Wer kommentieren darf (neue Organisationen)**: Bei **Ansehen** kommentieren alle, die das
  Dashboard lesen dürfen, bei **Bearbeiten** nur, wer es ändern darf. Bestehende Organisationen
  behalten ihre Einstellung.
- **Erledigte Kommentare löschen nach (Tagen)**: 0 behält sie.

Eine Organisation stellt **Wer kommentieren darf** für sich ein; Zurücksetzen führt zum Wert des
Servers. Kommentieren braucht außerdem das Recht `comments:write`. Eigene Rollen von vor Version 0.9.2
haben es nicht: Die Liste der Rollen kennzeichnet sie, und auf der Seite der Rolle gibst du es ihnen.

Eine Organisation kann Bilder, Anwesenheit und Kommentare für ihre Mitglieder abschalten, unter **Verwaltung** >
**Organisation** > **Zusammenarbeit**. In E-Mails, Berichten und öffentlichen Links erscheint nie
ein Bild.

### Ausgehende Verbindungen

**Ausgehende Verbindungen** (in den Grundlagen des Servers, nach **Netzwerk und HTTPS**) legt
fest, über welche Proxys Kalzit ins Netz geht. Kalzit braucht keinen Proxy: **Direkt** reicht für
alles, und nichts auf dieser Seite ist nötig, um offline zu arbeiten.

**Profile.** Ein Profil sagt, wie eine Verbindung den Server verlässt:

- **Direkt**: ohne Proxy. Eingebaut und fest; Datenquellen und die Anmeldung mit OpenID Connect
  nutzen es, solange du nichts änderst.
- **Standard**: eingebaut; es hält den Proxy früherer Versionen, und Kalzits eigene Dienste nutzen
  es: Plugin-Katalog und Pakete, Update-Prüfung und Download, Let's Encrypt (ACME), die
  KI-Anbieter, Webhooks, Slack, Teams und Jira des Alertings, Kartenbilder und Sicherungen nach S3.
- Eigene Profile, jedes mit einer **Art**: **Direkt**, **System** (der Proxy, den der
  Kalzit-Dienst in seiner Umgebung findet, `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` und
  `NO_PROXY`; unter Windows, wenn sie leer sind, der WinHTTP-Proxy des Rechners) oder **Manuell**
  mit einer Proxy-Adresse: `http://`, `https://` oder `socks5://` mit Host und Port. Ein zweiter
  Proxy ist ein zweites Profil.

Jedes Profil hat **Ausnahmen** (Hosts, `.domain`, Adressen und Netze, die direkt erreicht werden;
`<local>` ist jeder Name ohne Punkt, wie in den Proxy-Einstellungen von Windows; `*` heißt: dieses
Profil nutzt nie seinen Proxy), eine Zeit für den **Verbindungsaufbau** (1 bis
60 s, Vorgabe 10 s), Benutzer und Passwort für den Proxy (verschlüsselt gespeichert, nie wieder
angezeigt und nur mit der Adresse benutzt, für die es gesetzt wurde), **Zusätzliche
Stammzertifikate** für einen Proxy, der TLS prüft und neu signiert, und bei einem
`https://`-Proxy einen **Fingerabdruck** statt einer CA. Mit `http://` oder `socks5://` gehen
Benutzer und Passwort unverschlüsselt zum Proxy (die Seite sagt das); nimm `https://`, wenn du dem
Netz dazwischen nicht traust.

**Testen und speichern.** Die Felder eines Profils hängen zusammen, deshalb speicherst du ein
Profil einmal, mit einem **Speichern**. **Testen** zeigt jeden Schritt mit seiner Zeit:
Verbindung, TLS zum Proxy und Anmeldung. Ein optionales **Ziel** lädt eine Adresse über das
Profil (nie Kalzit selbst); scheitert nur das Ziel, kannst du trotzdem speichern. Ohne Ziel ruft
der Test nichts im Internet auf. Jedes Speichern neuer Verbindungswerte führt dieselben Schritte
auf dem Server erneut aus, sodass gespeichert ist, was gerade bestanden hat; ein gescheiterter
Schritt nennt sein Feld. Name, Beschreibung und Ausnahmen speicherst du ohne sie. Ist das
Zertifikat des Proxys nicht vertrauenswürdig, hält **Diesem Zertifikat vertrauen…** seinen
Fingerabdruck fest. Ein benutztes Profil lässt
sich nicht löschen; der Dialog nennt, was es nutzt.

**Zuordnung.** Eine Zeile je Kalzit-Dienst wählt sein Profil; eine Änderung gilt sofort, mit
Rückgängig, und laufende Anfragen behalten ihren Weg. Ein KI-Anbieter kann eine eigene Zuordnung
haben. E-Mail (SMTP) und LDAP gehen immer direkt. Zuordnungen und Profile aus `kalzit.toml`
(`[[network.profile]]`, `[network.routes]`) oder `KALZIT_NETWORK_ROUTE_<DIENST>` stehen gesperrt
mit ihrer Quelle.

**Datenquellen und Kontaktpunkte.** Eine Quelle wählt ihr Profil unter **Verbindung über** in
ihrer Verbindung; Vorgabe ist Direkt. Jede Quelle über HTTP kann ein Profil nutzen, Redis und
ClickHouse (nativ) über SOCKS5 oder HTTP CONNECT; Arten mit eigenem Treiber (PostgreSQL, MySQL,
SQL Server, Oracle, MongoDB, Neo4j und Memgraph, Gremlin) zeigen das Feld ausgeschaltet mit dem
Grund. Ein Kontaktpunkt für Webhook, Slack, Teams oder Jira folgt dem Alerting, außer er wählt ein
Profil. Organisationen wählen nur unter den Profilen, die ein Server-Admin für sie freigegeben hat
(**Für Organisationen freigeben**: nur Server, alle oder ausgewählte); Benutzer und Passwort des
Proxys sehen sie nie.

**Wie eine Anfrage hinausgeht.** Kalzit löst jedes Ziel selbst auf und prüft es (nie eine
Metadatenadresse, nie Kalzit selbst oder seine Datenbank, die erlaubten Ziele der Datenquellen)
und schickt den Proxy dann zur **geprüften Adresse**: `CONNECT 203.0.113.7:443` oder SOCKS5 mit
der Adresse, bei reinem http die Adresse in der Anfragezeile und der Name im `Host`. TLS wird
danach gegen den Namen geprüft. Ein Name, dessen Antwort sich zwischen Prüfung und Verbindung
ändert (DNS-Rebinding), erreicht so keine andere Adresse. Über einen `https://`- oder gepinnten
Proxy geht auch ein reines http-Ziel durch einen Tunnel (`CONNECT 203.0.113.7:80`); ein Proxy, der
`CONNECT` nur zu SSL-Ports erlaubt (Squids Standard), lehnt es ab. Der Proxy selbst darf im
privaten Netz stehen, aber nie Kalzits eigener Listener oder der Server seiner eigenen Datenbank
sein.

**Namen auflösen: Proxy.** Für Netze ohne eigenes DNS, in denen nur der Proxy Namen auflöst,
kann ein Profil den Proxy auflösen lassen. Kalzit prüft dann nur den Namen (Adressliterale,
erlaubte Ziele nach Namen, Ausnahmen) und gibt ihn dem Proxy, deshalb **muss der Proxy private
(RFC 1918), Loopback-, Link-Local- und Cloud-Metadatenadressen und die eigenen Adressen des
Kalzit-Servers selbst ablehnen**. Die Umstellung steht im Audit-Log. Für squid zum Beispiel:

```
acl to_private dst 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 127.0.0.0/8 169.254.0.0/16 100.64.0.0/10 ::1 fc00::/7 fe80::/10
acl kalzit dst 203.0.113.10
http_access deny to_private
http_access deny CONNECT to_private
http_access deny CONNECT kalzit
```

Ein Proxy, der Ziele nur nach Namen erlaubt, sieht eine Adresse, solange Kalzit auflöst; erlaube
diese Ziele nach Adresse, oder nimm für dieses Profil **Namen auflösen: Proxy**.

Details: [Netzwerkprofile](../../api/network.md).

### Karte

**Karte** legt die Quelle der Kartenbilder für jede Karte des Servers fest: das Karten-Panel und
Graphen im Layout **Karte**. Nach der Installation ist sie aus; dann zeichnen Karten ihre Orte auf
Länder- und Regionsumrisse, die mit Kalzit mitkommen, und kein Kartendienst wird gefragt. Das
Einschalten öffnet ein Formular: **Adresse der Kartenbilder** (eine `https://`-Adresse mit `{z}`,
`{x}` und `{y}`, dazu `{key}`, wo der Dienst einen Zugangsschlüssel will; einfaches `http` nur für
diesen Computer), **Quellenangabe** (Pflicht, steht auf jeder Karte), **Höchste Zoomstufe**, ein
optionaler **Zugangsschlüssel** (verschlüsselt gespeichert, nie im Browser zu sehen) sowie Größe
und Dauer des Caches. **Kartenbilder testen** lädt ein Bild; **Speichern** testet noch einmal und
speichert nur, wenn dieses Bild geladen wurde. Ausschalten wirkt sofort, mit Rückgängig, und leert
den Cache.

Browser fragen immer nur Kalzit (`/api/map/tiles/{z}/{x}/{y}`), mit einer Anmeldung oder einem
gültigen öffentlichen Link, der eine Karte zeigt; der Kalzit-Server prüft die Zahlen gegen die
höchste Zoomstufe, nimmt das Bild aus seinem Cache oder holt es (über den Proxy, den die Zuordnung unter
[Ausgehende Verbindungen](#ausgehende-verbindungen) nennt, wenn dort einer steht) und begrenzt, wie viele Bilder
eine Person oder ein öffentlicher Link holen lassen kann. Fällt die Quelle aus, zeichnen
Karten die Umrisse und sagen es, und diese Seite zeigt den letzten Fehler. Details:
[Kartenbilder](../../api/map.md).

### Einstellungen exportieren und importieren

**Verwaltung** > **Server** > **Export und Import** (für Org-Admins ohne
Server-Rechte: **Verwaltung** > **Organisation** > **Export und Import**) lädt die Einstellungen
des Servers oder die einer Organisation als JSON-Datei herunter; exportiert werden nur Einstellungen, die du ändern darfst, und
nie Geheimnisse. **Importieren** zeigt jede Änderung („Wird geändert“, „Unverändert“, „Gesperrt“,
„Abgelehnt“, „Hier unbekannt“), bevor irgendetwas angewendet wird, wendet alle zusammen an und lässt
sich rückgängig machen.

### Einstellungen für Daten und Aufbewahrung

Unter **Datenquellen und Ziele**: die erlaubten Ordner für SQLite- und Dateiquellen, eine optionale
Liste erlaubter Ziele, das Zeitlimit für Abfragen (30 s), das Zeilenlimit (100.000) und der
Abfrage-Cache mit seinem Speicherlimit und **Cache leeren** ([Performance und
Caching](performance.md)). Unter **Speicher und Aufbewahrung**: die Aufbewahrung des Audit-Logs, wie
viele Dashboard-Versionen behalten werden (100; 0 behält jede Version), wie viele Tage gelöschte
Datenquellen im Papierkorb bleiben (30; weniger Tage gelten nur für danach gelöschte Quellen, mehr
Tage auch für die schon im Papierkorb), ob und wie lange Nutzung aufgezeichnet wird
([Nutzung](#nutzung)) und der Plugin-Ordner, dort nur lesbar, weil er in `kalzit.toml` steht
([Plugins](plugins.md#plugin-ordner)). Einstellungen können auch aus
`KALZIT_SETTING_<KEY>`-Variablen kommen; jeder Schlüssel ist in
[settings and dashboards](../../api/settings-dashboards.md#settings) aufgeführt.

## Updates

**Verwaltung** > **Server** > **Updates** (Server-Admins). Kalzit installiert nur Versionen, die mit seinem
eingebauten Schlüssel signiert sind; eine ältere Version, eine veränderte Datei oder ein Paket für
eine andere Plattform wird abgelehnt. Die vollständige Anleitung für Betreiber, mit dem
Release-Schlüssel, der Kommandozeile und der Wiederherstellung, steht in der
[Anleitung zu Updates](../../operations/de/updates.md).

![Updates](../../screenshots/updates.png)

### Online

1. **Jetzt suchen** (oder **Automatisch suchen**, täglich, standardmäßig aus; **Kanal** Stabil oder
   Vorschau). Eine neue Version erscheint mit ihren Versionshinweisen, ihrer Größe und der geprüften
   Signatur. Kanal, tägliche Suche und Wartungsfenster werden nur hier gesetzt, gelten sofort und
   lassen sich rückgängig machen; die Einstellungen darunter auf derselben Seite enthalten die
   Zahl der behaltenen Versionen und das Zeitlimit für die Gesundheitsprüfung.
2. **Herunterladen**, dann **Jetzt installieren**, oder plane es: **Heute … planen** oder **Morgen …
   planen** startet im **Wartungsfenster** (02:00 bis 04:00, sofern du es nicht änderst).
3. Kalzit sichert seine Datenbank, ersetzt sich selbst, startet neu und prüft, dass es gesund ist.
   Ist es innerhalb des Zeitlimits (standardmäßig 60 s) nicht gesund, kehrt es von selbst zur
   vorigen Version und Datenbank zurück.

Die Online-Installation läuft unter Linux mit systemd automatisch (wenn das Dienstkonto die
Programmdatei ersetzen darf). Anderswo, etwa unter Windows, lädt Kalzit die Version herunter, prüft
sie und zeigt den Befehl, den du bei gestopptem Kalzit ausführst (`kalzit update apply`); beim nächsten Start prüft sich Kalzit selbst und kehrt von selbst zur vorigen Version zurück, wenn es nicht gesund ist. In einem
Container aktualisierst du das Image.

### Offline

Für Server ohne Internetzugang: Lade das `.kalzit-update`-Paket aus dem GitHub-Release von
`Kalzit-dev/Kalzit` herunter, bring es hinüber und zieh es auf die Seite Updates. Es wird geprüft
(Ed25519 gegen den eingebauten Schlüssel, die Version muss neuer sein) und dann wie ein
Online-Update installiert.

### Sicherungen und Zurücksetzen

- **Vor dem Update** zeigt, was bereit ist: eine Sicherung der Datenbank (mit ihrer Größe), freier
  Speicherplatz und die Zahl aktiver Benutzer, die eine kurze Unterbrechung sehen werden. Mit
  PostgreSQL als Kalzits eigener Datenbank macht Kalzit keine Sicherung: Nutze `pg_dump` und
  bestätige es.
- **Sicherungen** listet sie, **Jetzt sichern** fügt eine manuelle hinzu, jede lässt sich
  herunterladen (der Download steht im Audit-Log). Sicherungen enthalten Passwort-Hashes und
  verschlüsselte Geheimnisse: Bewahre Downloads sicher auf. Ältere Sicherungen werden automatisch
  entfernt.
- **Verlauf** listet jedes Update: wer es gestartet hat, wie lange es gedauert hat und wie es endete
  (**Erfolgreich**, **Zurückgesetzt** oder **Abgebrochen, nichts geändert**). **Zu dieser Version
  zurückkehren** stellt eine behaltene frühere Version wieder her; hat sich das Datenbankschema
  seitdem geändert, ersetzt die Sicherung, die beim Verlassen dieser Version entstand, die
  Datenbank, und spätere Änderungen gehen verloren; Kalzit fragt vorher nach. Auf der
  Kommandozeile `kalzit update rollback <version>` bei gestopptem Kalzit.
- Sichere den Secrets-Schlüssel zusammen mit der Datenbank; siehe
  [Sichern und wiederherstellen](backup.md).

## Über Kalzit

**Hilfe** > **Über Kalzit** steht jeder angemeldeten Person offen; Server-Admins finden die Seite
auch am Ende von **Verwaltung** > **Server**. Sie zeigt:

- Die Version und das Datum des Builds; Server-Admins sehen auch den Build (Commit) und in einer
  Zeile den Update-Zustand mit **Zu den Updates**. Die Seite liest diesen Zustand nur: Suchen und
  Installieren bleiben unter [Updates](#updates), und das Öffnen der Seite schickt nichts nach
  außen.
- **Versionshinweise** dieser und der früheren Versionen. Sie sind Teil von Kalzit und brauchen
  kein Internet; die Zusammenfassung dieser Version steht offen, **Verbessert** und **Behoben**
  öffnen sich mit einem Klick.
- **Diese Installation**: dein Browser und die Oberfläche (Sprache und Darstellung). Server-Admins sehen
  auch das System des Servers, Kalzits eigene Datenbank und wo der Datenordner festgelegt ist
  (Standardort, `kalzit.toml` oder die Umgebung). Der Pfad selbst steht nie auf der Seite.
- **Hilfe und Links**: das eingebaute Handbuch, die Website, der Quellcode, **Problem melden** und
  **Sicherheitslücke melden**.
- **Lizenz** (AGPL-3.0) mit dem, was sie von dir verlangt, und die Pakete der Drittanbieter mit
  Suche.

**Für Fehlerbericht kopieren** legt einen kurzen englischen Text in die Zwischenablage: die
Version, was du von dieser Installation siehst, deinen Browser und den Pfad der Seite. **Was
kopiert wird** zeigt den Text vorher. Kalzit sendet nichts; füge ihn selbst in deinen Bericht ein.
Er enthält nie die Adresse des Servers, Pfade, Namen oder Einstellungen.
