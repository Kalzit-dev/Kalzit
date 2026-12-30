---
lead: "Eine ganze Zahl, die man tippt oder um eins bewegt: Minus, Feld, Plus."
since: "0.9.2"
example: number-stepper
accessibility:
  - term: "Tastatur"
    text: "Tippen und die Pfeiltasten ändern nur den Text; die Zahl gilt mit Eingabe oder beim Verlassen des Felds. Eingabe sendet das Formular darum nicht."
  - term: "Grenzen"
    text: "Eine Zahl außerhalb von `min` und `max` wird zur nächsten erlaubten. An einer Grenze behält der Button den Fokus."
  - term: "Name"
    text: "Die Buttons sagen, was sie ändern: „Höhe: weniger“."
rules:
  - do:
      code: '<NumberStepper lessLabel="Höhe: weniger" moreLabel="Höhe: mehr" … />'
      text: "Eine kleine Zahl, die man oft um eins ändert."
    dont:
      code: '<NumberStepper lessLabel="Port: weniger" … />'
      text: "Ein Port. Niemand bewegt ihn um eins, eine `Input` oder `NumberInput` genügt."
related:
  - file: Slider
    note: "eine Zahl, die man an ihrer Wirkung beurteilt"
  - file: Field
    note: "eine `Input` für Zahlen, die man kennt"
---

## NumberInput

Das Feld allein, mit denselben Regeln beim Tippen, für eine ganze Zahl, die nur getippt wird.
