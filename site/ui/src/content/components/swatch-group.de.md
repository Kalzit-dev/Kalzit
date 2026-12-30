---
lead: "Eine Farbe aus wenigen, als Farbfelder gezeigt."
since: "0.9.2"
example: swatch-group
accessibility:
  - term: "Name"
    text: "Jedes Farbfeld hat einen Namen, der vorgelesen wird und als Tooltip erscheint. Eine Farbe allein sagt vielen Menschen nichts."
  - term: "Tastatur"
    text: "Radiobuttons: ein Tab-Halt, die Pfeiltasten bewegen und wählen."
  - term: "Aussehen"
    text: "Das gewählte Farbfeld hat einen Haken auf neutralem Grund, nie einen farbigen Ring."
rules:
  - do:
      code: '<SwatchGroup label="Farbe" options={colors} action={<Button size="small">Eigene Farbe…</Button>} … />'
      text: "Wenige benannte Farben und ein Weg zu jeder anderen."
    dont:
      code: 'options={[{ value: "1", label: "#6aa3d8", … }]}'
      text: "Ein Hex-Wert als Name."
related:
  - file: ColorInput
    note: "jede Farbe"
  - file: Select
    note: "eine lange Liste benannter Farben"
  - file: ChoiceCard
    note: "eine Wahl mit Bild und Satz"
---
