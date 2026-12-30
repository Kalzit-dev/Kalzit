---
lead: "Der Platz, an dem das nächste Element einer Liste stehen würde, gestrichelt, mit einem Plus. Ein Druck fügt es dort hinzu."
since: "0.9.2"
example: add-place
accessibility:
  - term: "Rolle und Name"
    text: "Ein Button, benannt nach dem, was er hinzufügt: „Dashboard anheften“, nicht nur „Hinzufügen“."
  - term: "Tastatur"
    text: "Ein Tabstopp nach dem letzten Eintrag, also in der Reihenfolge der Liste erreichbar."
rules:
  - do:
      code: '<AddPlace onClick={pin}>Dashboard anheften</AddPlace>'
      text: "Am Ende der Liste, zu der er etwas hinzufügt."
    dont:
      code: '<Toolbar><AddPlace>Neu</AddPlace></Toolbar>'
      text: "In einer Werkzeugleiste, wo nichts an seiner Stelle stehen würde."
related:
  - file: Button
    note: "Hinzufügen aus einer Titelzeile oder Werkzeugleiste"
  - file: EmptyState
    note: "die Liste hat noch nichts"
---
