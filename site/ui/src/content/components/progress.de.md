---
lead: "Wie weit eine lange Aufgabe gekommen ist: ein dünner neutraler Balken in einer Pille, nie eine Akzentfüllung. Ohne Wert zeigt er, dass die Aufgabe läuft."
example: progress
accessibility:
  - term: "Rolle und Name"
    text: "Das eigene `<progress>` des Browsers, damit Screenreader seinen Wert vorlesen. `label` benennt ihn; ein Balken allein sagt nichts."
  - term: "Unbekannter Wert"
    text: "Weggelassen, solange die Größe unbekannt ist: Der Balken hat dann keinen Wert, und Screenreader sagen, dass er ohne einen läuft."
rules:
  - do:
      code: '<Progress value={40} label="Sicherung wird heruntergeladen" />'
      text: "Ein Name, der sagt, was läuft."
    dont:
      code: '<Progress value={40} label="Fortschritt" />'
      text: "Ein Name, der nur wiederholt, was ein Balken ist."
related:
  - file: Skeleton
    note: "Inhalt, der noch lädt"
  - file: Button
    note: "loading, für die Aktion, die sie gestartet hat"
---
