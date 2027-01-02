---
lead: "Ein kleiner Punkt am Anfang einer Zeile, der einen Zustand auf einen Blick zeigt, neben dem Wort, das ihn nennt."
since: "0.9.2"
example: status-dot
accessibility:
  - term: "Vorlesen"
    text: "Für Screenreader versteckt, weil das Wort daneben steht. Steht er allein, gibt ihm `label` einen Namen."
  - term: "Ohne Farben"
    text: "In erzwungenen Farben des Systems behält der Punkt die Textfarbe; aus oder pausiert bleibt ein Ring."
rules:
  - do:
      code: '<StatusDot tone="danger" /> Feuert'
      text: "Der Punkt und das Wort."
    dont:
      code: '<StatusDot tone="danger" />'
      text: "Die Farbe allein: Nicht alle können die Töne unterscheiden."
related:
  - file: Badge
    note: "ein Zustand als kurzes Wort auf einer Fläche"
  - file: StateStrip
    note: "Zustände über die Zeit"
---
