---
lead: "Eine Nachricht schreiben und senden: ein Feld, das mit dem Text wächst, eine Reihe mit Auswahl und ein runder Button."
since: "0.9.2"
example: composer
accessibility:
  - term: "Tastatur"
    text: "Eingabe sendet, Umschalt+Eingabe beginnt eine neue Zeile. Escape im Feld stoppt eine laufende Antwort."
  - term: "Fokus"
    text: "Senden und Stopp sind ein Button. So bleibt der Fokus auf ihm, wenn eine Antwort beginnt und endet."
  - term: "Zustand"
    text: "Mit `disabledReason` bleibt das Feld beschreibbar, und der Button sagt, warum nichts gesendet werden kann."
rules:
  - do:
      code: 'disabledReason="Du hast heute keine Anfragen mehr."'
      text: "Es sagt, warum, und das Getippte bleibt."
    dont:
      code: '<Textarea disabled={busy} /> <Button>Send</Button>'
      text: "Ein Feld, das ausgeht, solange eine Antwort läuft."
related:
  - file: Field
    note: "eine `Textarea` in einem Formular"
  - file: InputWithButton
    note: "eine Eingabe mit einer kleinen Aktion darin"
---
