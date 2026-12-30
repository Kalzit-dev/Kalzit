---
lead: "Der Winkel, der eine Zeile eines Baums öffnet und schließt, in Zeilen mit fester Höhe."
since: "0.9.2"
example: tree-toggle
accessibility:
  - term: "Tastatur"
    text: "Er ist kein Tab-Halt. Die Zeile hat den Fokus und `aria-expanded`, und die Pfeiltasten des Baums öffnen und schließen sie."
  - term: "Name"
    text: "`label` sagt, was ein Druck jetzt tut: „checkout öffnen“."
  - term: "Zeiger"
    text: "Sein Ziel reicht über den Winkel hinaus und verschiebt nichts. Ein Druck wählt die Zeile nicht aus."
rules:
  - do:
      code: '<div role="row" aria-expanded={open} tabIndex={0}><TreeToggle … /> checkout</div>'
      text: "In einer Zeile, die den Fokus und den Zustand hat."
    dont:
      code: '<TreeToggle label="Erweiterte Optionen" … />'
      text: "Allein auf einer Seite, wo keine Taste ihn erreicht. Das ist ein `Disclosure`."
related:
  - file: Disclosure
    note: "Inhalt, der sich öffnet, mit eigenem Tab-Halt"
  - file: NavToggle
    note: "zeigt die Seiten einer Gruppe in der Navigation"
---

## TreeLeaf

Der Platz eines `TreeToggle` in einer Zeile, die nichts zu öffnen hat, damit alle Namen in einer Linie stehen.
