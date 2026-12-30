---
lead: "Die Leiste, die einen Editor speichert. Sie erscheint am unteren Rand, sobald etwas geändert ist, sagt, was geändert ist, und bietet Verwerfen und Speichern an."
example: save-bar
accessibility:
  - term: "Rolle und Name"
    text: "Ein benannter Bereich („Speichern“ oder dein `label`), den ein Screenreader anspringen kann."
  - term: "Was geändert ist"
    text: "Der Text nennt die geänderten Felder. Eine Farbe allein sagt es nie."
  - term: "Beim Speichern"
    text: "Der Button zeigt, dass er arbeitet, und behält den Fokus. Ein zweiter Klick tut nichts, und Verwerfen wartet."
  - term: "Auf dem Telefon"
    text: "Die Leiste nimmt am unteren Rand die ganze Breite ein. Ihre Buttons sind so hoch, wie ein Finger es braucht."
rules:
  - do:
      code: 'changes={["Zeitraum", "Empfänger"]}'
      text: "Die Namen der geänderten Felder, in der Reihenfolge des Formulars."
    dont:
      code: 'changes={["2 Änderungen"]}'
      text: "Eine Zahl, zu der man die Felder erst suchen muss."
  - do:
      code: '<SaveBar changes={changed} onSave={save} onDiscard={reset} />'
      text: "Eine Leiste für eine Seite mit mehreren Feldern, die zusammengehören."
    dont:
      code: '<Switch label="Tipps anzeigen" … /><SaveBar … />'
      text: "Eine Leiste für einen einzelnen Schalter: Der gilt sofort, mit Rückgängig."
related:
  - file: Dialog
    note: "ein kurzes Formular in einer eigenen Ebene"
  - file: Toaster
    note: "sagt, dass etwas gilt, mit Rückgängig"
  - pattern: forms
    note: "Muster"
---

## ActionBar

Dieselbe Leiste mit den Hauptaktionen einer Seite auf dem Telefon, statt der Aktionen im Seitenkopf. Sie hat keinen Text; die Aktionen teilen sich die Breite.
