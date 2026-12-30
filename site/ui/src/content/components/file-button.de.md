---
lead: "Ein Button, der die Dateiauswahl des Browsers öffnet, für eine Zeile oder ein Formular."
since: "0.9.2"
example: file-button
accessibility:
  - term: "Rolle und Name"
    text: "Ein Button, benannt durch seine Worte. Die Dateieingabe dahinter wird nicht gezeigt und nicht vorgelesen."
  - term: "Tastatur"
    text: "Eingabe und Leertaste öffnen die Auswahl; danach ist der Fokus wieder auf dem Button."
  - term: "Grenzen"
    text: "`accept` filtert nur, was die Auswahl zeigt. Trotzdem lässt sich jede Datei wählen, prüfe sie also selbst."
rules:
  - do:
      code: '<FileButton accept=".png,.svg" onFile={check}>Logo ersetzen</FileButton>'
      text: "Worte, die sagen, wofür die Datei ist."
    dont:
      code: '<input type="file" />'
      text: "Das eigene Element des Browsers, das überall anders aussieht."
related:
  - file: FileDrop
    note: "eine große Fläche, die auch eine abgelegte Datei nimmt"
  - file: Button
    note: "jede andere Aktion"
---
