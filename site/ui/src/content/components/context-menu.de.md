---
lead: "Das Menü einer Sache, geöffnet dort, wo danach gefragt wird: per Rechtsklick, langem Drücken oder Umschalt+F10 und der Menütaste am fokussierten Element."
example: context-menu
accessibility:
  - term: "Öffnen"
    text: "Rechtsklick, langes Drücken auf Touch, oder Umschalt+F10 und die Menütaste. Das eigene Menü von Kalzit öffnet sich nur, wo eine Sache eins hat; sonst bleibt das des Browsers."
  - term: "Fokus"
    text: "Der erste verfügbare Eintrag hat den Fokus. Esc und Tab schließen es und geben den Fokus zurück."
  - term: "Tastatur"
    text: "Pfeiltasten bewegen rundum durch die Liste, Pos1 und Ende gehen an die Enden, Anfangsbuchstaben springen, wie in jedem Menü des Kits."
  - term: "Schließen"
    text: "Ein Klick daneben, ein Scrollen, das seine Sache bewegt, eine Größenänderung oder das Verlassen des Fensters schließen es."
rules:
  - do:
      code: 'const menu = useContextMenu({ title: row.name, entries });'
      text: "Dieselben Einträge wie im ToolbarMenu der Zeile, damit die Maus nie der einzige Weg ist."
    dont:
      code: '<Row onContextMenu={…} />'
      text: "Aktionen nur per Rechtsklick, ohne Button und ohne Taste dorthin."
related:
  - file: Menu
    note: "die Einträge und ihre Elemente"
  - file: ToolbarMenu
    note: "dasselbe Menü aus einem Button"
  - file: List
    note: "Zeilen mit einem Kontextmenü"
---
