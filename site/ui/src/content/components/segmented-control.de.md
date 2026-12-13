---
lead: "Eine Wahl aus wenigen Werten, die sofort gilt, alle sichtbar. Der gewählte Teil hat eine leise Füllung und Gewicht, nie die Akzentfarbe."
example: segmented-control
accessibility:
  - term: "Rolle und Name"
    text: "Eine `radiogroup` aus Radio-Buttons, benannt mit `label` oder `labelledBy`."
  - term: "Tastatur"
    text: "Pfeiltasten bewegen und wählen; Tab verlässt die Gruppe."
  - term: "Wenig Platz"
    text: "Wo die Reihe breiter ist als ihr Platz, stehen die Teile in voller Breite untereinander, statt in ein Raster umzubrechen."
  - term: "Nicht verfügbare Werte"
    text: "Ein Wert mit `disabled` bleibt sichtbar und lässt sich nicht wählen."
rules:
  - do:
      code: 'options={[{ value: "list", label: "Liste" }, { value: "tiles", label: "Kacheln" }]}'
      text: "Zwei bis vier kurze Worte."
    dont:
      code: 'options={zones.map(…)}'
      text: "Eine lange Liste in eine Reihe gezwängt: Das ist ein `Select`."
related:
  - file: Select
    note: "eine Wahl aus einer längeren Liste"
  - file: Tabs
    note: "wechselt zwischen Ansichten einer Seite"
  - file: Switch
    note: "an oder aus"
---
