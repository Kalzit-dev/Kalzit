---
lead: "Felder untereinander im Abstand des Kits, gesendet mit Eingabe oder dem Button zum Absenden."
since: "0.9.2"
example: form
accessibility:
  - term: "Tastatur"
    text: "Eingabe in einem Feld sendet das Formular, wenn es `onSubmit` hat."
  - term: "Fehler"
    text: "Die App prüft und sagt an jedem `Field`, was nicht stimmt. Die eigenen Blasen des Browsers erscheinen nie."
  - term: "Zustand"
    text: "Gib `onSubmit` von Anfang an oder nie. Kommt oder geht es, werden die Felder neu gebaut und verlieren das Getippte."
rules:
  - do:
      code: '<Form onSubmit={save}><Field label="Name">…</Field></Form>'
      text: "Labels über den Feldern, eines unter dem anderen."
    dont:
      code: '<form className="form"><input /></form>'
      text: "Das rohe Element mit der Klasse des Kits."
related:
  - file: FormCard
    note: "Einstellungen mit einem Speichern, auf einer Seite"
  - file: Dialog
    note: "`FormDialog` für ein Formular in einem Dialog"
  - file: SettingRow
    note: "Einstellungen, die sofort gelten"
  - file: Field
    note: "ein einzelnes Feld"
---

## FormActions

Die Buttons am Ende eines `Form`: zuerst der zum Absenden, dann die leiseren.
