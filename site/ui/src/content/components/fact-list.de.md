---
lead: "Angaben als Begriffe und Werte: was eine Antwort gelesen hat, wohin Daten gehen, woraus etwas besteht."
since: "0.9.2"
example: fact-list
accessibility:
  - term: "Aufbau"
    text: "Eine echte `dl`. Ein Screenreader liest also jeden Wert mit seinem Begriff vor."
  - term: "Telefon"
    text: "Die Werte rücken unter ihre Begriffe."
rules:
  - do:
      code: '{ term: "Datenquelle", value: "Bestellungen" }'
      text: "Ein kurzer Begriff, jeder einmal in der Liste."
    dont:
      code: '<p>Datenquelle: Bestellungen, Zeilen: 1.200</p>'
      text: "Paare, die in einem Satz ineinander laufen."
related:
  - file: Table
    note: "mehrere Dinge mit denselben Spalten"
  - file: FigureTile
    note: "eine Zahl, die heraussticht"
  - file: FileValuesCard
    note: "Werte aus der Datei oder der Umgebung"
---
