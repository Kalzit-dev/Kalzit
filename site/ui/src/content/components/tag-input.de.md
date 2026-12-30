---
lead: "Mehrere freie Werte in einem Feld, jeder ein Tag: Feldnamen, Adressen. Aus einer eingefügten Liste wird ein Tag je Zeile."
since: "0.9.2"
example: tag-input
accessibility:
  - term: "Tastatur"
    text: "Eingabe fügt das Getippte hinzu. Rücktaste im leeren Feld nimmt den letzten Tag weg. Jeder Button zum Entfernen ist ein Tab-Halt."
  - term: "Fokus"
    text: "Nach dem Entfernen geht er zum nächsten Tag, zuletzt zum Feld."
  - term: "Fehler"
    text: "Ein Wert, den die Stelle nicht nimmt, geht zurück ins Feld, und das `Field` sagt, warum."
  - term: "Laden"
    text: "Mit `busy` wartet es auf das laufende Speichern; das Getippte bleibt."
rules:
  - do:
      code: 'removeLabel: `${name} entfernen`'
      text: "Jeder Button nennt, was er entfernt."
    dont:
      code: '<Input placeholder="a, b, c" />'
      text: "Eine Liste mit Kommas in einem einfachen Feld."
related:
  - file: MultiSelect
    note: "mehrere Werte aus einer Liste"
  - file: Tag
    note: "ein Wert außerhalb eines Felds"
  - file: FilterChip
    note: "Filter, die man je in einem Popup ändert"
---
