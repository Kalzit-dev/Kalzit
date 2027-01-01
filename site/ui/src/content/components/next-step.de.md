---
lead: "Einer von wenigen Wegen, nach etwas Erledigtem weiterzumachen, über die ganze Breite: ein Icon, ein Titel, ein Satz und ein Pfeil."
since: "0.9.2"
example: next-step
accessibility:
  - term: "Rolle und Name"
    text: "Ein Button, wo er etwas startet, ein Link, wo er irgendwohin führt. Titel und Satz sind sein Name."
  - term: "Laden"
    text: "Mit `loading` behält er den Fokus, und ein weiterer Druck tut nichts."
rules:
  - do:
      code: '<NextStepButton icon="explore" title="Sieh dir deine Daten an" text="Öffne die neue Quelle in Explore" />'
      text: "Zwei oder drei Wege, jeder mit einem Satz, der sagt, was er bringt."
    dont:
      code: '<NextStepButton icon="check" title="Weiter" text="Weitermachen" />'
      text: "Die nächste Seite eines Formulars. Das ist ein `Button`."
related:
  - file: Button
    note: "eine Aktion oder die nächste Seite eines Formulars"
  - file: ChoiceCard
    note: "eine Wahl, die erst später bestätigt wird"
  - file: EmptyState
    note: "es ist noch nichts da"
---

## NextStepContent

Icon, Titel, Satz und Pfeil allein, für einen `Link` des Routers mit der Klasse `nextStepClass`.

## NextStepButton

Der ganze Schritt als Button, für einen Weg, der hier etwas startet.
