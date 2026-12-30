---
lead: "Mehrere Werte aus einer Liste: ein Button mit einer Zusammenfassung, der ein Menü mit Checkboxen öffnet."
since: "0.9.2"
example: multi-select
accessibility:
  - term: "Tastatur"
    text: "Die Pfeiltasten bewegen, Leertaste oder Eingabe schaltet um und das Menü bleibt offen, Escape oder Tab schließt es. Eine lange Liste hat eine Suche."
  - term: "Grenzen"
    text: "Ein Eintrag mit `disabledReason` bleibt erreichbar, und sein Grund wird vorgelesen. Das Erreichen von `max` wird angesagt."
  - term: "Handy"
    text: "Eine lange Liste öffnet sich als Fläche von unten."
rules:
  - do:
      code: '<MultiSelect label="Datenquellen" max={2} maxHint="Höchstens 2 Quellen." … />'
      text: "Eine Grenze, die in Worten genannt wird."
    dont:
      code: '<MultiSelect label="Status" options={anUndAus} … />'
      text: "Zwei Einträge. Zwei `Checkbox` zeigen sie ohne Menü."
related:
  - file: Select
    note: "ein Wert"
  - file: Checkbox
    note: "wenige, die alle sichtbar bleiben"
  - file: TagInput
    note: "Werte, die frei getippt werden"
  - file: Combobox
    note: "eine Suche, deren Treffer etwas tun"
---
