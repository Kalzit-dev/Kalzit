---
lead: "Eine Zahl aus einem kleinen Bereich, die man an ihrer Wirkung beurteilt, etwa die Größe eines Punkts. Der Wert steht daneben."
since: "0.9.2"
example: slider
accessibility:
  - term: "Tastatur"
    text: "Der Schieberegler des Systems: Die Pfeiltasten bewegen um einen Schritt, Bild auf und Bild ab weiter, Pos1 und Ende bis an die Grenzen."
  - term: "Werte"
    text: "`valueText` wird statt der Zahl gezeigt und vorgelesen, wo die Zahl wenig sagt (ein Tag, ein Schritt eines Verlaufs)."
rules:
  - do:
      code: '<Field label="Punktgröße"><Slider min={1} max={8} … /></Field>'
      text: "Die Wirkung ist beim Bewegen zu sehen."
    dont:
      code: '<Field label="Timeout"><Slider min={0} max={60000} … /></Field>'
      text: "Ein genauer Wert aus Tausenden. Lass ihn tippen."
related:
  - file: RangeSlider
    note: "zwei Enden eines Bereichs"
  - file: NumberStepper
    note: "eine Zahl, getippt oder um eins bewegt"
  - file: SegmentedControl
    note: "wenige benannte Werte"
---
