---
lead: "Der Kasten um eine Liste oder Tabelle, die die ganze Breite nutzt. Er misst sich selbst und sagt der Liste darin, wie viel Platz sie hat: Ab 1152 px teilen sich die Spalten die Breite, ab 1500 px und ab 2600 px kommen weitere Spalten dazu."
example: list-area
accessibility:
  - term: "Aufbau"
    text: "Ein einfacher Kasten ohne Rolle. Die Liste oder Tabelle darin behält ihren Namen und ihre Rollen."
  - term: "Spalten einer Stufe"
    text: "Was eine Stufe bringt, steht nur dort im Dokument, wo es sichtbar ist. So hört ein Screenreader keinen Wert doppelt und keine versteckte Spalte."
rules:
  - do:
      code: '<ListArea><List columns label="Personen">…</List></ListArea>'
      text: "Lass die Liste ihre eigene Breite messen: Neben einer Spalte mit Abschnitten hat sie weniger Platz als die Seite."
    dont:
      code: '@media (min-width: 1500px)'
      text: "Spalten, die dem Fenster folgen. Neben einer anderen Spalte kommen sie zu früh."
  - do:
      code: 'facts={["Admin", null, "heute"]}'
      text: "Nenne in jeder Zeile dieselben Angaben und `null` für eine, die sie nicht hat. So stehen die Spalten untereinander."
    dont:
      code: 'facts={["Admin", "heute"]}'
      text: "Eine ausgelassene Angabe: Jede spätere rückt eine Spalte nach links."
related:
  - file: List
    note: "Zeilen einer Sache"
  - file: Table
    note: "Spalten mit `shared`; `TableScroll` misst sich selbst"
---

## ListRoomProvider

Gibt einen Platz weiter, den etwas anderes gemessen hat. `TableScroll` und `ListArea` tun das selbst.

## ListStep

Zeigt seinen Inhalt ab einer Stufe (`from`) oder bis zu einer (`until`): ein Wert unter dem Namen, der später eine eigene Spalte hat.
