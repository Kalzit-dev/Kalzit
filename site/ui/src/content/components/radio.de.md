---
lead: "Eine von wenigen Möglichkeiten in einem Formular, jede in Worten, mit Platz für eine Zeile dazu."
since: "0.9.2"
example: radio
accessibility:
  - term: "Tastatur"
    text: "Die Gruppe ist ein Tabstopp. Die Pfeiltasten bewegen und wählen."
  - term: "Name"
    text: "`label` benennt die Gruppe. Jeder Radiobutton heißt nach seinen Worten, seine `description` wird danach vorgelesen."
  - term: "Fehler"
    text: "Hinweis und Fehler gehören zur Gruppe und werden mit ihr vorgelesen."
rules:
  - do:
      code: '<RadioGroup label="Exportieren als" value={format} onChange={setFormat}>…</RadioGroup>'
      text: "Wenige Möglichkeiten, die alle sichtbar bleiben."
    dont:
      code: '<RadioGroup label="Land" …>'
      text: "Zweihundert Einträge. Das ist ein `Select`."
related:
  - file: SegmentedControl
    note: "zwei bis fünf kurze Werte, die sofort gelten"
  - file: Select
    note: "eine lange Liste"
  - file: ChoiceCard
    note: "Wege, die je einen Satz oder ein Bild brauchen"
  - file: Checkbox
    note: "mehrere zugleich"
---

## RadioGroup

Die Gruppe: ihre Legende, der gewählte `value`, Hinweis und Fehler. `layout="row"` stellt kurze Möglichkeiten nebeneinander, `columns` ordnet Karten und Kacheln an. Ein Feld, das zu einer Möglichkeit gehört, darf zwischen den Radiobuttons stehen.
