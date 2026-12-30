---
lead: "Ein Ja oder Nein, das ein Formular speichert, mit dem Label als Ziel. Für eine Einstellung, die sofort gilt, nimm einen Switch."
example: checkbox
accessibility:
  - term: "Rolle und Name"
    text: "Ein natives `input type=\"checkbox\"`, benannt durch sein Label. `description` ist mit `aria-describedby` verbunden."
  - term: "Tastatur"
    text: "Die Leertaste schaltet um, wie bei jeder Checkbox."
  - term: "Ziel"
    text: "Das Label gehört zum Ziel, so lässt sich die ganze Zeile anklicken."
  - term: "Gemischt"
    text: "`indeterminate` zeigt den gemischten Zustand und wird so vorgelesen, für ein Kästchen über einer Liste, in der manche angehakt sind."
  - term: "Aussehen"
    text: "Das Kästchen des Systems in der Textfarbe, nie in der Akzentfarbe."
rules:
  - do:
      code: '<Checkbox label="Testmail senden" checked={test} onChange={toggle} />'
      text: "Eine Wahl, die mit dem Formular gespeichert wird."
    dont:
      code: '<Checkbox label="Dunkle Darstellung" onChange={applyNow} />'
      text: "Eine Einstellung, die sofort gilt: Das ist ein `Switch`."
related:
  - file: Switch
    note: "eine Einstellung an oder aus, die sofort gilt"
  - file: Field
    note: "FieldGroup für eine Liste von Checkboxen"
---
