---
lead: "Eine Nachricht schreiben und senden: ein Feld, das mit dem Text wächst, eine Reihe mit Auswahl und ein runder Button."
since: "0.9.2"
example: composer
accessibility:
  - term: "Tastatur"
    text: "Eingabe sendet, Umschalt+Eingabe beginnt eine neue Zeile. Esc im Feld stoppt eine laufende Antwort."
  - term: "Ergänzen"
    text: "`suggestions` stellt unter das Feld eine Liste zum Wort an der Einfügemarke (Personen nach „@“). Der Fokus bleibt im Feld; Pfeiltasten, Eingabe und Esc gehören der Liste, solange sie offen ist."
  - term: "Eine Zeile"
    text: "Mit `compact` ist er eine Zeile, bis das Feld den Fokus oder einen Text hat: für eine Antwort unter dem, worauf sie antwortet. `lead` zeigt davor, wer schreibt."
  - term: "Fokus"
    text: "Senden und Stopp sind ein Button. So bleibt der Fokus auf ihm, wenn eine Antwort beginnt und endet."
  - term: "Zustand"
    text: "Mit `disabledReason` bleibt das Feld beschreibbar, und der Button sagt, warum nichts gesendet werden kann."
rules:
  - do:
      code: 'disabledReason="Du hast heute keine Anfragen mehr."'
      text: "Es sagt, warum, und das Getippte bleibt."
    dont:
      code: '<Textarea disabled={busy} /> <Button>Senden</Button>'
      text: "Ein Feld, das ausgeht, solange eine Antwort läuft."
related:
  - file: Combobox
    note: "`useCombobox` und `ComboboxList`, für `suggestions`"
  - file: Field
    note: "eine `Textarea` in einem Formular"
  - file: InputWithButton
    note: "eine Eingabe mit einer kleinen Aktion darin"
---
