---
lead: "Eine Zeile Text, die ihre Spalte mit Auslassungspunkten kürzen darf. Solange sie gekürzt ist, ist der ganze Text ihr Titel; solange sie passt, hat sie keinen."
example: cut-text
accessibility:
  - term: "Ganzer Text"
    text: "Der Text auf der Seite ist immer ganz, damit Screenreader und die Suche des Browsers alles lesen; nur die Augen sehen ihn gekürzt."
  - term: "Titel"
    text: "Nur gesetzt, solange der Text gekürzt ist, damit ein Zeiger den Rest zeigen kann und kein Tooltip einen sichtbaren Text wiederholt."
  - term: "Zeilen"
    text: "Mit `lines` und einer Klasse, die ihn auf wenige Zeilen begrenzt, wird er nach der letzten gekürzt."
rules:
  - do:
      code: '<CutText className="truncate" text={panel.title} />'
      text: "Namen, die in einer schmalen Spalte lang sein können."
    dont:
      code: '<span className="truncate" title={panel.title}>{panel.title}</span>'
      text: "Ein Titel, der immer da ist, auch wenn der ganze Text sichtbar ist."
related:
  - file: Table
    note: "Spalten, die ihre Zellen kürzen"
  - file: List
    note: "Zeilen mit langen Namen"
---
