---
lead: "Werte, die nur `kalzit.toml` oder die Umgebung setzt, als Text in einer Karte, immer der letzten ihrer Seite."
since: "0.9.2"
example: file-values-card
accessibility:
  - term: "Vorlesen"
    text: "Text, keine Bedienelemente. Jeder Wert wird mit seinem Namen vorgelesen, dann, woher er kommt."
  - term: "Werte"
    text: "`null` zeigt „nicht gesetzt“. `isDefault` kennzeichnet die Vorgabe von Kalzit."
rules:
  - do:
      code: 'source: "server.http_addr"'
      text: "Der Schlüssel, nach dem du in der Datei suchst."
    dont:
      code: '<Input disabled value="0.0.0.0:3000" />'
      text: "Ein Bedienelement, das nie funktioniert."
related:
  - file: SettingRow
    note: "Einstellungen, die sich hier ändern lassen"
  - file: FactList
    note: "Angaben zu einer Sache"
---
