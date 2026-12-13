---
lead: "Eine Texteingabe mit Label in einem: ein Field um ein Input. Nimm sie für den einfachen Fall; bau ein Field selbst, wenn das Bedienelement etwas anderes ist."
example: text-field
accessibility:
  - term: "Name und Beschreibung"
    text: "Das Label benennt die Eingabe; Hinweis und Fehler sind mit `aria-describedby` verbunden und werden beim Fokus vorgelesen."
  - term: "Fehler"
    text: "Ein Fehler setzt `aria-invalid`. Die Worte sagen, was zu tun ist, und ein Icon steht daneben."
  - term: "Wert"
    text: "Gesteuert: Die Seite hält `value` und bekommt jede Änderung über `onValueChange`."
rules:
  - do:
      code: '<TextField label="Titel" hint="Bis zu 80 Zeichen." … />'
      text: "Eine Regel für den Wert, gesagt, bevor sie verletzt wird."
    dont:
      code: '<TextField label="Titel" error="Ungültige Eingabe." … />'
      text: "Ein Fehler, der nicht sagt, was falsch ist oder was zu tun ist."
related:
  - file: Field
    note: "Label, Bedienelement, Hinweis und Fehler für jedes Element"
  - file: Select
    note: "eine Wahl aus einer Liste"
---
