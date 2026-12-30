---
lead: "„Zum Inhalt springen“: der erste Halt der Tastatur auf einer Seite. Er führt an der Navigation vorbei und ist unsichtbar, bis er den Fokus hat."
since: "0.9.2"
example: skip-link
accessibility:
  - term: "Tastatur"
    text: "Der erste Tabstopp. Eingabe setzt den Fokus auf `target`, das `main` der Seite mit `tabIndex={-1}`."
  - term: "Rolle und Name"
    text: "Ein Button, kein Link auf „#content“, damit der Verlauf des Browsers keinen zusätzlichen Eintrag bekommt."
rules:
  - do:
      code: '<SkipLink target={main}>Zum Inhalt springen</SkipLink>'
      text: "Einmal je Layout, vor allem anderen."
    dont:
      code: '<main><SkipLink … /></main>'
      text: "Im Inhalt selbst, wo es nichts mehr zu überspringen gibt."
related:
  - file: NavToggle
    note: "zeigt und verbirgt die Navigation"
  - file: Page
    note: "der Inhalt, zu dem er führt"
---
