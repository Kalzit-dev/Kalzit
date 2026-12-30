---
lead: "Einstellungen, die voneinander abhängen und mit einem Speichern zusammen gesichert werden, etwa ein Mailserver."
since: "0.9.2"
example: form-card
accessibility:
  - term: "Name"
    text: "`title` ist die Überschrift und benennt das Formular."
  - term: "Ansage"
    text: "`result` sagt, was der letzte Test oder das letzte Speichern ergab. Es wird ruhig angesagt, der Text braucht also keine eigene `role`."
  - term: "Telefon"
    text: "Eine `FieldRow` stellt ihre zwei Felder untereinander, wo kein Platz ist."
rules:
  - do:
      code: '<FormCard title="Mailserver" actions={<><Button>Testen</Button><Button type="submit" variant="primary">Speichern</Button></>}>'
      text: "Leise Buttons zuerst, Speichern zuletzt."
    dont:
      code: '<FormCard title="Darstellung">…<Switch … /></FormCard>'
      text: "Einstellungen, die sofort gelten könnten. Das ist eine `SettingCard`."
related:
  - file: SettingRow
    note: "Einstellungen, die sofort gelten"
  - file: Form
    note: "Felder ohne Karte, etwa in einem Dialog"
  - file: FileValuesCard
    note: "Werte, die nur die Datei setzt"
---

## FieldRow

Zwei kurze Bedienelemente nebeneinander: zwei `Field` oder in einem `Field` ein Bedienelement und sein Button. `layout="lead"` gibt dem ersten den Platz, den das zweite übrig lässt, etwa Host und Port.
