---
lead: "Eine Kennzahl, die eine Seite über ihrer Liste zusammenfasst: was sie zählt, der Wert und eine Zeile, die ihn erklärt. Mehrere stehen nebeneinander in FigureTiles."
example: figure-tile
accessibility:
  - term: "Vorlesen"
    text: "Label, Wert und Notiz werden in dieser Reihenfolge als Text vorgelesen; die Kennzahl ist kein Button."
  - term: "Gruppe"
    text: "`FigureTiles` ist eine benannte Liste, wo `label` angegeben ist und die Überschrift darüber sie nicht benennt."
  - term: "Lange Werte"
    text: "Ein abgeschnittenes Label steht ganz in seinem Titel; `small` setzt einen Wert, der ein Datum oder Satz ist, eine Stufe kleiner."
rules:
  - do:
      code: '<FigureTile label="Laufen bald ab" value="2" note="in 7 Tagen" />'
      text: "Eine Zahl mit dem, was sie zählt, und warum es zählt."
    dont:
      code: '<FigureTile label="" value="2" />'
      text: "Eine Zahl, ohne zu sagen, was sie zählt."
  - do:
      code: '<FigureTiles>… wenige Kennzahlen …</FigureTiles>'
      text: "Wenige Zahlen, die die Seite zusammenfassen."
    dont:
      code: '<FigureTiles>… eine Kennzahl je Eintrag …</FigureTiles>'
      text: "Kennzahlen als Liste von Einträgen: Das ist eine `List` oder `Table`."
related:
  - file: Card
    note: "ein Kasten für Einstellungen, Zeilen oder Angaben"
  - file: Badge
    note: "eine Anzahl in einer Zeile"
---

## FigureTiles

Eine Reihe von Kennzahlen über der Liste einer Seite. `narrow` hält sie in einer Reihe in einer schmalen Spalte.
