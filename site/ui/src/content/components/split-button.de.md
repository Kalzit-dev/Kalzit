---
lead: "Ein Button mit einem Menü seiner Varianten daneben, zu einem Bedienelement verbunden: Speichern mit „Speichern unter…“, Aktualisieren mit seinem Intervall."
since: "0.9.2"
example: split-button
accessibility:
  - term: "Name"
    text: "Zwei Namen: die Worte des Buttons und `menuLabel` für die Menühälfte, etwa „Weitere Wege zu speichern“."
  - term: "Tastatur"
    text: "Zwei Tabstopps. Der zweite öffnet das Menü; darin bewegen die Pfeiltasten, Escape schließt es und der Fokus kehrt zurück."
  - term: "Zustand"
    text: "Das Menü funktioniert weiter, wenn der Button deaktiviert ist. So bleibt ein anderer Weg offen."
rules:
  - do:
      code: '<SplitButton menuLabel="Weitere Wege zu speichern" entries={waysToSave} onClick={save}>Speichern</SplitButton>'
      text: "Die übliche Aktion auf dem Button, ihre Varianten im Menü."
    dont:
      code: '<SplitButton menuLabel="Mehr" entries={[exportFile, remove]}>Speichern</SplitButton>'
      text: "Aktionen im Menü, die mit dem Button nichts zu tun haben."
related:
  - file: Button
    note: "eine Aktion ohne Varianten"
  - file: ToolbarMenu
    note: "mehrere Aktionen, von denen keine die übliche ist"
---
