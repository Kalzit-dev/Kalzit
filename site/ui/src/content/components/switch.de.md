---
lead: "Eine Einstellung an oder aus, die sofort gilt. Er hat keine eigenen Worte; die Zeile, in der er steht, benennt ihn."
example: switch
accessibility:
  - term: "Rolle und Name"
    text: "Ein natives `input type=\"checkbox\"` mit `role=\"switch\"`. Benenne ihn mit `aria-labelledby` (dem Label der Zeile) oder `aria-label`."
  - term: "Tastatur"
    text: "Die Leertaste schaltet ihn."
  - term: "Zustand"
    text: "Vorgelesen als an oder aus. Die Lage des Knopfs zeigt ihn, nicht eine Farbe allein."
rules:
  - do:
      code: '<span id="weekends">Wochenenden zeigen</span><Switch aria-labelledby="weekends" … />'
      text: "Die Worte der Zeile benennen den Switch."
    dont:
      code: '<Switch checked={on} onChange={toggle} />'
      text: "Ein Switch ohne Namen: Ein Screenreader hört nur „Schalter, an“."
  - do:
      code: '<Switch … onChange={(event) => save(event.target.checked)} />'
      text: "Er gilt sofort, mit Rückgängig, wo die Einstellung zählt."
    dont:
      code: '<Switch … /> … <Button>Speichern</Button>'
      text: "Ein Switch, der auf Speichern wartet: Das ist eine `Checkbox`."
related:
  - file: Checkbox
    note: "eine Wahl, die ein Formular speichert"
  - file: SegmentedControl
    note: "eine Wahl aus wenigen Werten"
---
