---
lead: "Ein Filter, der gerade gilt, als Chip, dessen Teile sich einzeln ändern lassen, mit einem Button zum Entfernen."
since: "0.9.2"
example: filter-chip
accessibility:
  - term: "Name"
    text: "`removeLabel` nennt den Filter: „region = eu entfernen“."
  - term: "Tastatur"
    text: "Jeder Teil und jeder Button zum Entfernen ist ein Tab-Halt."
  - term: "Fokus"
    text: "Nach dem Entfernen geht er zum nächsten Chip, zuletzt zu `afterLast`, meist „Filter hinzufügen“."
  - term: "Zustand"
    text: "Ein ruhender Filter (`resting`) ist blasser. Sage in seinem Text, warum er gerade nicht wirkt."
rules:
  - do:
      code: '<FilterChipPart tone="value" open={open} onClick={edit}>eu</FilterChipPart>'
      text: "Jeder Teil öffnet das Popup an seiner Stelle."
    dont:
      code: '<FilterChip …><FilterChipPart …>eu</FilterChipPart></FilterChip>'
      text: "Nur ein Wert, ohne das Feld, das er filtert."
related:
  - file: Tag
    note: "ein Wert, der nur entfernt oder umgeschaltet wird"
  - file: FilterPopover
    note: "ein Filter über einer Liste"
  - file: ListToolbar
    note: "Suche und Filter einer Liste"
---

## FilterChips

Die Liste der Chips. Lass sie auf der Seite, auch wenn es keine gibt, damit der Fokus nach dem letzten seinen Weg findet.

## FilterChipPart

Ein Teil des Filters, ein Button, der sein Popup öffnet: das Feld, der Vergleich (`sign`) oder der Wert (`value`).
