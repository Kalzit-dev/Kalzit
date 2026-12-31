---
lead: "Ein Teil eines Bereichs mit einem Griff an jedem Ende, etwa die Dauern, die eine Suche behält."
since: "0.9.2"
example: range-slider
accessibility:
  - term: "Tastatur"
    text: "Zwei Tab-Halte, jeder mit den Tasten eines `Slider`. Ein Griff hält am anderen an."
  - term: "Name"
    text: "Jedes Ende hat ein eigenes `label` („Von“, „Bis“) und, wo die Zahl wenig sagt, einen `valueText`."
  - term: "Werte"
    text: "Er zeigt keine Zahlen. Setze das Bild der Daten darüber und Felder für die genauen Enden daneben."
rules:
  - do:
      code: '<Histogram … /> <RangeSlider min={0} max={500} … />'
      text: "Unter einem Bild dessen, was im Bereich liegt."
    dont:
      code: '<Slider … /> <Slider … />'
      text: "Zwei Regler, die nichts voneinander wissen."
related:
  - file: Slider
    note: "eine Zahl"
  - file: Calendar
    note: "ein Zeitraum aus Tagen"
---
