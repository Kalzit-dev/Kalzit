---
lead: "Personen nebeneinander, überlappend: wer gerade da ist. Was nicht passt, steht als „+n“ da."
since: "0.9.2"
example: avatar-row
accessibility:
  - term: "Tastatur"
    text: "Jeder Avatar und „+n“ ist ein Tab-Halt; ein Druck öffnet die Liste aller, die `onOpen` zeigt."
  - term: "Screenreader"
    text: "Die Reihe ist eine Gruppe, benannt durch `label`; jeder Button sagt den Namen und `detail`. Kommt oder geht jemand, wird nichts vorgelesen."
  - term: "Bewegung"
    text: "Wer kommt, gleitet herein, wer geht, blendet aus; mit verringerter Bewegung bewegt sich nichts."
rules:
  - do:
      code: 'detail="bearbeitet seit 14:02"'
      text: "Was die Person tut, in Worten: Der Stift allein wird nicht vorgelesen."
    dont:
      code: 'detail=""'
      text: "Ein Stift oder ein verblasstes Bild, das nur das Auge erkennt."
related:
  - file: Avatar
    note: "eine Person"
  - file: Popover
    note: "die Liste aller"
---
