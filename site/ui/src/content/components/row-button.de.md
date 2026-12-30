---
lead: "Eine Zeile einer Liste, die als Ganzes ein Button ist: eine Abfrage, die lädt, ein Schritt eines Plans, der seine Details zeigt."
since: "0.9.2"
example: row-button
accessibility:
  - term: "Rolle und Name"
    text: "Ein Button. Sein ganzer Text ist sein Name, auch die Angabe am Ende (`detail`), halt ihn also kurz."
  - term: "Zustand"
    text: "`pressed` kennzeichnet die gewählte Zeile mit einer leisen Fläche und `aria-pressed`; bei erzwungenen Farben zeigt sie ein Rahmen."
  - term: "Tastatur"
    text: "Jede Zeile ist ein Tab-Halt; Eingabe und Leertaste drücken sie."
rules:
  - do:
      code: '<RowButton pressed={chosen} onClick={load}>Anfragen pro Minute</RowButton>'
      text: "Die ganze Zeile tut eine Sache hier auf der Seite."
    dont:
      code: '<RowButton onClick={open}>… <IconButton icon="trash" /></RowButton>'
      text: "Ein zweites Bedienelement im Button. Nimm eine `Row` mit `actions`."
related:
  - file: List
    note: "Zeilen, die zu einer Seite führen oder eigene Aktionen haben"
  - file: Menu
    note: "Einträge eines Menüs"
  - file: ValueButton
    note: "nur der Name oder ein Wert ist der Button"
---
