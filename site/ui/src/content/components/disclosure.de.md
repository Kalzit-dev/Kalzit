---
lead: "Inhalt, der sich bei Bedarf öffnet, etwa erweiterte Optionen. Das eigene Details-Element des Browsers, mit einem leisen Winkel, der sich beim Öffnen dreht."
example: disclosure
variantNotes:
  - name: DisclosureSection
    since: "0.9.2"
    text: "Ein Teil eines Formulars unter einer Überschrift, siehe unten."
  - name: DisclosureButton
    since: "0.9.2"
    text: "Die Zeile, die einen Teil woanders öffnet, siehe unten."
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

## DisclosureSection

Ein Teil eines Formulars unter einer Überschrift, der sich öffnet und schließt, mit einer `summary`, die im geschlossenen Zustand sagt, was darin steht. Der Aufrufer hält `open`. `size="small"` für einen schmalen Bereich.

## DisclosureButton

Nur die Zeile, die einen Teil öffnet, der woanders angeordnet ist, etwa die Zeilen eines Rasters. Ein Button mit `aria-expanded`. Wo sich der Inhalt direkt darunter in einem Block öffnet, nimm `Disclosure` oder `DisclosureSection`.
