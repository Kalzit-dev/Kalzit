---
lead: "Ein Button, der Navigation zeigt und verbirgt: die Seitenleiste, die Schublade auf dem Handy, die Seiten einer Gruppe. Sein Aussehen kommt von seiner Stelle."
since: "0.9.2"
example: nav-toggle
accessibility:
  - term: "Name"
    text: "`label` sagt, was er zeigt, etwa „Seiten unter Dashboards“. Es bleibt gleich; der Zustand sagt, ob es offen ist."
  - term: "Zustand"
    text: "`expanded` wird zu `aria-expanded`. `dialog` sagt, dass sich der Teil über der Seite öffnet."
  - term: "Touch"
    text: "Die Stelle bringt das Aussehen mit und damit auch 44 px auf Touch."
rules:
  - do:
      code: '<NavToggle label="Seitenleiste" expanded={open} controls={id}>…</NavToggle>'
      text: "Ein Name für beide Zustände."
    dont:
      code: '<NavToggle label={open ? "Schließen" : "Öffnen"} expanded={open}>…</NavToggle>'
      text: "Ein Name, der mit dem Zustand wechselt. Ein Screenreader sagt dann „Schließen, aufgeklappt“."
related:
  - file: Disclosure
    note: "Inhalt auf der Seite, der sich öffnet"
  - file: IconButton
    note: "ein Icon, das etwas anderes tut"
  - file: TreeToggle
    note: "der Winkel einer Zeile in einem Baum"
---
