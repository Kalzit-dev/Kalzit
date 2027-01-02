---
lead: "Das Bild einer Person oder ihre Initialen in einem runden Kreis. Mit `person` (der Id) bekommen die Initialen eine von acht ruhigen Tönungen, für dieselbe Person immer dieselbe; ein Team bleibt neutral."
example: avatar
accessibility:
  - term: "Neben einem Namen"
    text: "Standardmäßig steht er neben dem geschriebenen Namen und ist für Screenreader verborgen, damit der Name nicht doppelt vorgelesen wird."
  - term: "Allein"
    text: "Mit `alone` ist er ein Bild, benannt durch `name`, für eine Reihe von Avataren ohne ihre Namen."
  - term: "Bearbeiten und untätig"
    text: "Der Stift von `editing` und das Verblassen von `idle` werden nicht vorgelesen: Sag beides im Namen oder daneben."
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
