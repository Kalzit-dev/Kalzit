---
lead: "Eine Meldung auf der Seite: eine getönte Fläche mit Icon, nie ein farbiger Rahmen oder Balken. Info, eine Warnung zum Beachten oder eine Gefahr."
example: notice
accessibility:
  - term: "Ton"
    text: "Jeder Ton hat sein eigenes Icon (Info, Dreieck, Achteck), und die Worte tragen die Bedeutung: Die Tönung ist nie das einzige Zeichen."
  - term: "Live-Region"
    text: "Eine Notice ist selbst keine Live-Region. Eine Meldung, die erscheint, während die Seite offen ist, gehört in eine Region, die schon besteht (`FormAlert`, eine Hülle mit `role=\"status\"`), oder bekommt `role`, wenn sie mit der Seite gezeichnet wird."
  - term: "Aktionen"
    text: "Buttons am Ende, etwa Rückgängig oder Schließen; sie rutschen unter den Text, wo die Meldung schmal ist."
rules:
  - do:
      code: '<Notice tone="warning">Das Zertifikat dieser Quelle wird nicht geprüft.</Notice>'
      text: "Etwas zum Beachten, das trotzdem funktioniert: warning."
    dont:
      code: '<Notice tone="danger">Das Zertifikat dieser Quelle wird nicht geprüft.</Notice>'
      text: "Danger für etwas, das kein Fehler ist: Das nutzt das Zeichen ab."
related:
  - file: FormAlert
    note: "das Problem eines Formulars, angesagt"
  - file: Toaster
    note: "eine kurze Meldung nach einer Aktion"
  - file: Badge
    note: "ein Zustand in einer Zeile"
---
