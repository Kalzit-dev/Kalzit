---
lead: "Inhalt, der sich bei Bedarf öffnet, etwa erweiterte Optionen. Das eigene Details-Element des Browsers, mit einem leisen Winkel, der sich beim Öffnen dreht."
example: disclosure
accessibility:
  - term: "Element"
    text: "Ein natives `details` mit seinem `summary`, damit Eingabe und Leertaste es öffnen und Screenreader aufgeklappt oder zugeklappt sagen, wie überall."
  - term: "Von der Suche gefunden"
    text: "Der Inhalt bleibt auch geschlossen auf der Seite, damit die Suche des Browsers ihn findet und öffnet."
  - term: "Aussehen"
    text: "Die Zusammenfassung zeichnet die Regel der App für jedes Text-Aufklappelement, damit alle gleich aussehen."
rules:
  - do:
      code: '<Disclosure summary="Erweiterte Optionen">…</Disclosure>'
      text: "Einstellungen, die die meisten nie brauchen, aus dem Weg."
    dont:
      code: '<Disclosure summary="Verbindung">…die Adresse…</Disclosure>'
      text: "Etwas, das alle brauchen, versteckt."
related:
  - file: Field
    note: "die Einstellungen darin"
  - file: Card
    note: "eine Gruppe, die immer offen ist"
---
