---
lead: "Gedämpfter, kleinerer Text: eine kurze Erklärung unter einer Gruppe von Bedienelementen, eine Notiz in einem Dialog, die Zeile einer leeren Liste."
example: hint
accessibility:
  - term: "Rolle"
    text: "Ein einfacher Absatz, vorgelesen, wo er steht."
  - term: "Beschreibung"
    text: "Der Hinweis eines Felds gehört in `Field hint`, das ihn mit dem Bedienelement verbindet. Gib einem Hint eine `id`, wo ein Element außerhalb eines Felds mit `aria-describedby` auf ihn zeigt."
  - term: "Hinweise zu Tasten"
    text: "`keyboardOnly` lässt einen Hinweis wie „Strg+Eingabe führt aus“ auf einem Touchscreen weg."
rules:
  - do:
      code: '<Field label="Name" hint="Erscheint in Listen.">'
      text: "Der Hinweis eines Felds im Feld, verbunden mit seinem Bedienelement."
    dont:
      code: '<Input … /><Hint>Erscheint in Listen.</Hint>'
      text: "Ein Hinweis neben einem Bedienelement, das nichts von ihm weiß."
related:
  - file: Field
    note: "Hinweise, verbunden mit einem Bedienelement"
  - file: Notice
    note: "eine Meldung, die Aufmerksamkeit braucht"
---
