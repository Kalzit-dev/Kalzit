---
lead: "Zustände über die Zeit als ein schmaler Streifen, etwa wann eine Alert-Regel gefeuert hat. Jeder Abschnitt hat die Farbe seines Zustands."
example: state-strip
accessibility:
  - term: "In Worten"
    text: "Die Farben sind nur für das Auge. Jeder Abschnitt hat einen `text` mit Zustand und Zeit, und ein Screenreader liest sie nacheinander vor."
  - term: "Tastatur"
    text: "Der Streifen zeigt nur etwas und tut nichts, also nimmt er keinen Fokus an."
  - term: "Farben"
    text: "Die Töne kommen aus den Zustands-Tokens und folgen der Darstellung: `danger`, `warning`, `success`, `muted` für keine Daten, `none` für einen leeren Abschnitt."
rules:
  - do:
      code: 'text: "Feuert von 15:59 bis 16:20"'
      text: "Zustand und Zeit des Abschnitts in Worten."
    dont:
      code: 'text: "danger"'
      text: "Der Name der Farbe: Er sagt nicht, was geschehen ist."
  - do:
      code: '<Row title="Warteschlange zu lang" detail={<Badge tone="danger">Feuert</Badge>} />'
      text: "Sage neben dem Streifen mit einem Wort, wie es jetzt ist."
    dont:
      code: '<StateStrip segments={[now]} … />'
      text: "Ein Streifen mit einem einzigen Abschnitt: Das ist ein `Badge`."
related:
  - file: Badge
    note: "der Zustand von jetzt, als Wort"
  - file: Progress
    note: "wie weit etwas gekommen ist"
---
