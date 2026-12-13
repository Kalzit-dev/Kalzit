---
lead: "Die Initialen einer Person oder eines Teams in einem runden neutralen Kreis, wo es kein Bild gibt. Die Tönung ist für alle gleich, nie eine Farbe je Person."
example: avatar
accessibility:
  - term: "Neben einem Namen"
    text: "Standardmäßig steht er neben dem geschriebenen Namen und ist für Screenreader verborgen, damit der Name nicht doppelt vorgelesen wird."
  - term: "Allein"
    text: "Mit `alone` ist er ein Bild, benannt durch `name`, für eine Reihe von Avataren ohne ihre Namen."
rules:
  - do:
      code: '<Avatar name="Mira Okafor" /> <span>Mira Okafor</span>'
      text: "Initialen neben dem geschriebenen Namen."
    dont:
      code: '<Avatar name="Mira Okafor" />'
      text: "Initialen allein ohne `alone`: Ein Screenreader hört nichts."
related:
  - file: List
    note: "Zeilen mit Personen"
  - file: Badge
    note: "ein Wort oder eine Zahl in einer Pille"
---
