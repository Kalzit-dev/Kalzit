---
lead: "Jede Farbe: die Farbauswahl des Browsers und ein Hex-Feld, die immer gleich stehen."
since: "0.9.2"
example: color-input
accessibility:
  - term: "Name"
    text: "`pickerLabel` benennt die Farbauswahl, `hexLabel` das Feld. Mit `labelled` sind beide zu sehen."
  - term: "Tastatur"
    text: "Zwei Tab-Halte: die Farbauswahl, dann das Hex-Feld."
  - term: "Fehler"
    text: "Ein falscher Text wird unter den Feldern benannt und ruhig angesagt. Die Farbe bleibt, wie sie war, bis der Text vollständig ist."
rules:
  - do:
      code: 'status={({ color }) => ({ text: contrastText(color) })}'
      text: "Eine Zeile, die sagt, wie gut Text auf der Farbe zu lesen ist."
    dont:
      code: '<input type="color" />'
      text: "Nur die Farbauswahl des Browsers, wo man keinen Wert tippen oder einfügen kann."
related:
  - file: SwatchGroup
    note: "eine Farbe aus wenigen mit Namen"
---
