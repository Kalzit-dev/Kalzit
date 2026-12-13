---
lead: "Eine Wahl aus einer Liste, von Kalzit gezeichnet. Nimm sie in einem Field; für eine kurze feste Liste reicht die eigene NativeSelect des Browsers."
example: select
accessibility:
  - term: "Muster"
    text: "Das Muster Select-only Combobox: Das Bedienelement ist ein Button und behält den Fokus, solange die Liste offen ist (`aria-activedescendant`)."
  - term: "Tastatur"
    text: "Pfeiltasten, Pos1, Ende, Bild auf und Bild ab bewegen. Getippte Buchstaben springen zu einer passenden Option. Eingabe und Leertaste wählen. Esc und Tab schließen."
  - term: "Suche"
    text: "Lange Listen bekommen ein Suchfeld darüber; `searchable` schaltet es an oder aus."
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
      code: '<SegmentedControl … options={[list, tiles, map]} />'
      text: "Zwei bis vier kurze Möglichkeiten, die sofort gelten: alle sichtbar."
    dont:
      code: '<Select …><option>Liste</option><option>Kacheln</option></Select>'
      text: "Zwei Möglichkeiten in einer Liste versteckt."
related:
  - file: Field
    note: "Label, Hinweis und Fehler darum"
  - file: SegmentedControl
    note: "wenige Möglichkeiten nebeneinander"
  - file: Menu
    note: "Aktionen, keine Werte"
---
