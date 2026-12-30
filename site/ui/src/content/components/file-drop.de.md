---
lead: "Eine Fläche, auf der du eine Datei ablegst oder die du drückst, um eine zu wählen."
since: "0.9.2"
example: file-drop
accessibility:
  - term: "Rolle und Name"
    text: "Die ganze Fläche ist das Label einer Dateieingabe. Label und Hinweis sind ihr Name."
  - term: "Tastatur"
    text: "Ein Tab-Halt; Eingabe und Leertaste öffnen die Auswahl des Browsers."
  - term: "Fehler"
    text: "`error` steht unter der Fläche und wird mit ihr vorgelesen."
  - term: "Grenzen"
    text: "Eine Datei auf einmal. Sie kann jeden Typ und jede Größe haben, prüfe sie also selbst."
rules:
  - do:
      code: 'hint="JSON, höchstens 10 MB"'
      text: "Es sagt vor der Wahl, was genommen wird."
    dont:
      code: 'error="Fehler 413"'
      text: "Eine Ablehnung, die niemand versteht."
related:
  - file: FileButton
    note: "ein Button in einer Zeile oder einem Formular"
---
