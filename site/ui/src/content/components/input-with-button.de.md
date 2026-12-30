---
lead: "Eine Eingabe mit einer kleinen Aktion in ihrem Rahmen: einen verborgenen Wert zeigen, den Text leeren."
since: "0.9.2"
example: input-with-button
accessibility:
  - term: "Tastatur"
    text: "Zwei Tab-Halte: die Eingabe, dann der Button. Nach einem Druck bleibt der Fokus auf dem Button."
  - term: "Name"
    text: "`buttonLabel` bleibt in beiden Zuständen gleich; `pressed` sagt, ob er an ist."
  - term: "Lange Texte"
    text: "Der Text läuft nie unter den Button."
rules:
  - do:
      code: '<InputWithButton icon="eye" buttonLabel="Code anzeigen" pressed={shown} … />'
      text: "Eine Aktion, die zum Text im Feld gehört."
    dont:
      code: '<InputWithButton icon="send" buttonLabel="Speichern" … />'
      text: "Der Button des Formulars. Er steht unter den Feldern."
related:
  - file: Field
    note: "die einfache Eingabe und das Label um beide"
  - file: Composer
    note: "eine Nachricht schreiben und senden"
  - file: FormCard
    note: "`FieldRow` für einen Button neben einem Feld"
---
