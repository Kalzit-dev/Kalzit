---
lead: "Einer von zwei bis vier Wegen, als Karte mit je einem Satz. Sie steht in einer `RadioGroup`."
since: "0.9.2"
example: choice-card
accessibility:
  - term: "Rolle und Name"
    text: "Ein Radiobutton seiner Gruppe. `label` ist sein Name, `description` wird danach vorgelesen."
  - term: "Tastatur"
    text: "Ein Tab-Halt für die Gruppe; die Pfeiltasten bewegen und wählen."
  - term: "Zeiger"
    text: "Die ganze Karte ist das Ziel. Mit `onConfirm` wählt ein Doppelklick und geht weiter; der Button des Dialogs tut dasselbe für die Tastatur."
  - term: "Aussehen"
    text: "Die gewählte Karte hat einen Haken und eine leise Fläche, nie einen farbigen Rahmen."
rules:
  - do:
      code: '<ChoiceCard value="passkey" label="Passkey" description="Dein Gerät bestätigt …" />'
      text: "Ein Satz, der bei der Entscheidung hilft."
    dont:
      code: '<ChoiceCard value="csv" label="CSV" />'
      text: "Ein einfaches Wort braucht keine Karte. Nimm einen `Radio`."
related:
  - file: Radio
    note: "einfache Möglichkeiten in einem Formular"
  - file: ActionTile
    note: "eine Kachel, die sofort etwas tut"
  - file: SwatchGroup
    note: "eine Farbe aus wenigen"
---

## PictureTile

Eine Möglichkeit, bei der das Aussehen zählt, etwa eine Darstellung: ein Bild, darunter der Name und ein Haken, wenn sie gewählt ist. Die `columns` der Gruppe ordnen die Kacheln an, `layout="row"` stellt das Bild für eine schmale Liste neben die Wörter, und `layout="small"` zeigt viele kleine Bilder ohne Rahmen.

Eine Kachel, die gerade nicht wählbar ist, ist `unavailable`: Sie wird weiter mit der Tastatur erreicht, ihr `hint` sagt, warum, und eine `action` darunter kann helfen. Ein `badge` steht nach dem Namen.
