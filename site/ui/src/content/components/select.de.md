---
lead: "Eine Wahl aus einer Liste, von Kalzit gezeichnet. Nimm sie in einem Field; für eine kurze feste Liste reicht die eigene NativeSelect des Browsers."
example: select
accessibility:
  - term: "Muster"
    text: "Das Muster Select-only Combobox: Das Bedienelement ist ein Button. Ohne Suchfeld behält es den Fokus, solange die Liste offen ist (`aria-activedescendant`); mit Suchfeld geht der Fokus in das Suchfeld."
  - term: "Tastatur"
    text: "Pfeiltasten, Pos1, Ende, Bild auf und Bild ab bewegen. Getippte Buchstaben springen zu einer passenden Option. Eingabe und Leertaste wählen. Tab wählt die aktive Option und geht weiter. Esc schließt ohne Wahl."
  - term: "Suche"
    text: "Lange Listen bekommen ein Suchfeld darüber; `searchable` schaltet es an oder aus."
  - term: "Auf dem Telefon"
    text: "Eine Liste ab acht Optionen öffnet sich als Blatt am unteren Rand, mit Zeilen, die groß genug für einen Finger sind."
  - term: "Labels"
    text: "In einem `Field` oder mit `htmlFor` oder einem umschließenden Label, wie bei einer nativen Auswahl."
rules:
  - do:
      code: '<Field label="Zeitzone"><Select value={zone} onChange={setZone}>…</Select></Field>'
      text: "Eine Auswahl mit ihrem Label, in einem Feld."
    dont:
      code: '<Select value={zone} onChange={setZone}>…</Select>'
      text: "Eine Auswahl ohne Namen: Ein Screenreader hört nur den gewählten Wert."
  - do:
      code: '<SegmentedControl … options={[list, cards, graph]} />'
      text: "Wenige kurze Möglichkeiten, die sofort gelten: alle sichtbar."
    dont:
      code: '<Select …><option>Liste</option><option>Karten</option></Select>'
      text: "Wenige Möglichkeiten in einer Liste versteckt."
related:
  - file: Field
    note: "Label, Hinweis und Fehler darum"
  - file: SegmentedControl
    note: "wenige Möglichkeiten nebeneinander"
  - file: Menu
    note: "Aktionen, keine Werte"
---
