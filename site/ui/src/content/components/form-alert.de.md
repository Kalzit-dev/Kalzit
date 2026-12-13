---
lead: "Der Platz für das Problem des ganzen Formulars, etwa ein fehlgeschlagenes Speichern. Lass ihn im Formular stehen; die Meldung erscheint darin, wenn es eine gibt."
example: form-alert
accessibility:
  - term: "Live-Region"
    text: "Eine Region mit `role=\"alert\"`, die auf der Seite bleibt, solange das Formular sichtbar ist. Screenreader sagen nur Änderungen in einer Region an, die schon besteht."
  - term: "Meldung"
    text: "Erscheint als `Notice` im Ton danger, nur wenn es etwas zu sagen gibt; sonst leer."
rules:
  - do:
      code: '<FormAlert>{saveError}</FormAlert>'
      text: "Immer gezeichnet; ihr Inhalt kommt und geht."
    dont:
      code: '{saveError && <FormAlert>{saveError}</FormAlert>}'
      text: "Nur mit einem Fehler gezeichnet: Ein Screenreader sagt ihn vielleicht nicht an."
  - do:
      code: '<Field label="Port" error="Gib eine Zahl von 1 bis 65535 ein.">'
      text: "Das Problem eines Felds am Feld."
    dont:
      code: '<FormAlert>Der Port ist falsch.</FormAlert>'
      text: "Die Probleme aller Felder oben gesammelt."
related:
  - file: Field
    note: "das Problem eines Felds"
  - file: Notice
    note: "die Meldung darin"
---
