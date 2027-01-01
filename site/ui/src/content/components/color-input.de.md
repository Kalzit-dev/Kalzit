---
lead: "Jede Farbe: die Farbauswahl des Browsers und ein Hex-Feld, die immer denselben Wert zeigen."
since: "0.9.2"
example: color-input
accessibility:
  - term: "Name"
    text: "`pickerLabel` benennt die Farbauswahl, `hexLabel` das Feld. Mit `labelled` sind beide zu sehen."
  - term: "Tastatur"
    text: "Zwei Tab-Halte: die Farbauswahl, dann das Hex-Feld."
  - term: "Fehler"
    text: "Ein falscher Text wird unter den Feldern benannt und ruhig angesagt. Solange der Text keine vollständige Farbe ist, bekommt `onChange` den Wert `null` und die Angabe, ob er leer oder falsch ist."
rules:
  - do:
      code: 'status={({ color, invalid }) => invalid ? { text: "Sechs Stellen, etwa #6aa3d8.", problem: true } : { text: contrastText(color) }}'
      text: "Eine Zeile, die zuerst einen falschen Text benennt und sonst sagt, wie gut Text auf der Farbe zu lesen ist."
    dont:
      code: '<input type="color" />'
      text: "Nur die Farbauswahl des Browsers, in die sich kein Wert tippen oder einfügen lässt."
related:
  - file: SwatchGroup
    note: "eine Farbe aus wenigen mit Namen"
---
