---
lead: "Eine Reihe von Bedienelementen, die immer eine Zeile bleibt. Wird es eng, werden ihre Teile kürzer oder rücken Schritt für Schritt in ein Menü „Mehr“."
since: "0.9.2"
example: toolbar
accessibility:
  - term: "Aufbau"
    text: "Eine benannte Gruppe. Jedes Bedienelement behält seinen eigenen Tab-Halt und seine eigenen Tasten."
  - term: "Fokus"
    text: "Rückt das fokussierte Element ein, geht der Fokus zu „Mehr“, und wieder zurück, wenn es zurückkommt."
rules:
  - do:
      code: '<ToolbarItem fold={2} menuEntry={history}>…</ToolbarItem>'
      text: "Das Unwichtigste geht zuerst, unter demselben Namen im Menü."
    dont:
      code: '.my-toolbar { overflow-x: auto; }'
      text: "Eine Reihe, die seitlich scrollt und ihr Ende versteckt."
related:
  - file: ListToolbar
    note: "Suche und Filter über einer Liste"
  - file: ToolbarMenu
    note: "ein Button mit einem Menü"
  - file: PageHeader
    note: "die Aktionen einer Seite"
---

## ToolbarGroup

Bedienelemente, die zusammenstehen, am Anfang oder am Ende der Reihe.

## ToolbarItem

Ein Bedienelement und wann es einrückt: `shortFrom` für das kürzere Wort, `fold` mit einem `menuEntry` für den Weg nach „Mehr“, `shrink` für eines, das gekürzt werden darf.

## ToolbarDivider

Eine dünne Linie zwischen zwei Arten von Bedienelementen.
