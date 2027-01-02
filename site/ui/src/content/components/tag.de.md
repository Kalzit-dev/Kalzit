---
lead: "Ein kleiner Chip für einen Wert, der zu etwas gehört: ein Label, ein Filter, ein Schritt. Er kann einen Button zum Entfernen tragen oder umschaltbar sein."
example: tag
accessibility:
  - term: "Vorlesen"
    text: "Sein Text wird vorgelesen, wo er steht."
  - term: "Entfernen"
    text: "Der Button zum Entfernen ist durch `removeLabel` benannt, das sagt, was verschwindet: „Filter region = eu entfernen“. Ein Icon allein sagt nichts."
  - term: "Umschalten"
    text: "Mit `onToggle` ist der ganze `Tag` ein Button mit `aria-pressed`; der gewählte hat eine leise Füllung."
  - term: "Auslösen"
    text: "Mit `onPress` ist er ein einfacher Button, der etwas mit seinem Wert tut; `icon` zeigt, was für ein Wert es ist."
  - term: "Aussehen"
    text: "Eine neutrale Pille mit Haarlinie, nie ein farbiger Rahmen."
rules:
  - do:
      code: '<Tag mono onRemove={remove} removeLabel="Filter region = eu entfernen">region = eu</Tag>'
      text: "Ein Button zum Entfernen, der nennt, was er entfernt."
    dont:
      code: '<Tag onRemove={remove} removeLabel="Entfernen">region = eu</Tag>'
      text: "Mehrere Buttons „Entfernen“ in einer Reihe, die alle gleich klingen."
related:
  - file: Badge
    note: "eine Zahl oder ein Zustand, kein Wert"
  - file: SegmentedControl
    note: "einer von wenigen Werten"
---
