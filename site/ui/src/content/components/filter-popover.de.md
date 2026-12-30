---
lead: "Ein Filter über einer Liste, der mehr als eine Auswahl ist, etwa ein Zeitraum mit eigenen Tagen: ein Button, der seine Bedienelemente öffnet."
since: "0.9.2"
example: filter-popover
accessibility:
  - term: "Name"
    text: "Der Button heißt nach `label` und, sobald etwas gesetzt ist, auch nach `value`."
  - term: "Tastatur"
    text: "Der Fokus geht in die Box; Escape schließt sie und kehrt zum Button zurück."
  - term: "Handy"
    text: "In der Fläche einer `ListToolbar` stehen seine Bedienelemente so da, wie sie sind."
rules:
  - do:
      code: '<FilterPopover label="Zeitraum" value="Letzte 7 Tage">…</FilterPopover>'
      text: "Was gesetzt ist, lässt sich lesen, ohne ihn zu öffnen."
    dont:
      code: '<FilterPopover label="Rolle"><Select … /></FilterPopover>'
      text: "Eine Auswahl aus einer Liste. Ein `LabelledSelect` braucht einen Druck weniger."
related:
  - file: ListToolbar
    note: "die Reihe, in der er steht"
  - file: Popover
    note: "eine Box neben einem beliebigen Button"
  - file: FilterChip
    note: "Filter, die man einzeln hinzufügt"
---
