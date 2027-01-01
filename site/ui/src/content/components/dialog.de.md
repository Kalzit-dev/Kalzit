---
lead: "Eine Frage oder eine kurze Aufgabe in einer Ebene über der Seite. Sie hat ein Schließen, das X in der Titelzeile; im Fuß stehen nur echte Aktionen."
example: dialog
accessibility:
  - term: "Rolle und Name"
    text: "`role=\"dialog\"` mit `aria-modal`, benannt durch den Titel. Mit `alert` ist er ein `alertdialog`, und sein Text wird sofort vorgelesen."
  - term: "Tastatur"
    text: "Tab und Umschalt+Tab bleiben im Dialog. Esc schließt nur die oberste Ebene."
  - term: "Fokus"
    text: "Beim Öffnen geht der Fokus auf `initialFocus`, sonst auf das erste Element mit `data-autofocus`, sonst auf das erste Bedienelement; auf das X nur, wenn es sonst nichts gibt. Beim Schließen kehrt er dorthin zurück, wo er war, oder daneben, wenn es das nicht mehr gibt."
  - term: "Auf dem Telefon"
    text: "Ein Dialog füllt den Bildschirm. Eine kurze Frage mit `fit`, wie jeder `ConfirmDialog`, ist ein Blatt am unteren Rand, so hoch wie ihr Inhalt."
  - term: "Getippte Eingaben"
    text: "Esc und die Zurück-Taste behalten, was getippt wurde, und sagen es. Abbrechen und das X verwerfen es. Mit `locked`, solange eine Änderung unterwegs ist, die sich nicht zurücknehmen lässt, warten Esc, die Zurück-Taste und das X auf die Antwort."
rules:
  - do:
      code: 'footer={<><Button onClick={close}>Abbrechen</Button><Button variant="primary">Umbenennen</Button></>}'
      text: "Ein Schließen: das X in der Titelzeile. Im Fuß stehen die Aktionen; die Hauptaktion sagt, was sie tut."
    dont:
      code: 'footer={<Button onClick={close}>Schließen</Button>}'
      text: "Ein zweites Schließen im Fuß, neben dem X."
  - do:
      code: '<ConfirmDialog title="Dashboard löschen?" confirmLabel="Löschen" … />'
      text: "Vor Endgültigem frage mit `ConfirmDialog`. Der Fokus steht zuerst auf Abbrechen."
    dont:
      code: '<Dialog title="Bist du sicher?" footer={<Button variant="primary">OK</Button>} … />'
      text: "Ein einfacher Dialog mit „OK“ vor etwas, das sich nicht zurücknehmen lässt."
related:
  - file: Drawer
    note: "eine Fläche von der Seite, für längere Arbeit"
  - file: Popover
    note: "ein kleines Feld neben seinem Button"
  - pattern: dialogs
    note: "Muster"
---

## DialogText

Gedämpfter Text in einem Dialog: die Frage einer Bestätigung oder eine kurze Erklärung.

## FormDialog

Ein Dialog, der ein Formular ist: Felder im Inhalt, Abbrechen und der Button zum Absenden im Fuß, mit einer Hauptaktion, die sagt, was sie tut. Eingabe in einem Feld sendet ab. Jedes Feld zeigt seinen eigenen Fehler; `error` hält nur, was zu keinem Feld gehört.

## ConfirmDialog

Fragt vor etwas, das sich nicht zurücknehmen lässt. Der Fokus steht zuerst auf Abbrechen, damit Eingabe nicht bestätigt. Solange er arbeitet, nimmt die Bestätigung keine Klicks an.
