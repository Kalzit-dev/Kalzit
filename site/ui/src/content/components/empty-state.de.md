---
lead: "Was eine Liste oder Seite zeigt, wenn noch nichts darin ist: was hier stehen würde, warum es leer ist, und der Weg weiter."
example: empty-state
accessibility:
  - term: "Region"
    text: "Eine `section`, benannt durch ihren Titel, der eine Überschrift ist, damit sie als ein Stück gefunden und gelesen wird."
  - term: "Icon"
    text: "Nur für die Augen; Titel und Text sagen alles. Es steht nur an schmalen Stellen, etwa auf einem Telefon oder in einem Panel."
  - term: "Aktion"
    text: "Eine Aktion im Aussehen des Kits: primary, wo der leere Zustand den Bildschirm führt, secondary, wo der Kopf der Seite die Hauptaktion schon hat."
rules:
  - do:
      code: '<EmptyState title="Noch keine Dashboards" action={{ label: "Neues Dashboard", … }}>'
      text: "Sage, was hier stehen würde, und biete den ersten Schritt an."
    dont:
      code: '<EmptyState title="Keine Daten">Nichts gefunden.</EmptyState>'
      text: "Worte, die nur die Leere wiederholen."
  - do:
      code: 'action={{ label: "Neues Dashboard", look: "secondary", … }}'
      text: "Secondary, wo der Kopf schon den primären Button hat."
    dont:
      code: 'action={{ label: "Neues Dashboard" }}  // und derselbe primäre Button im Kopf'
      text: "Ein zweiter primärer Button auf demselben Bildschirm."
related:
  - file: Skeleton
    note: "lädt noch"
  - file: Notice
    note: "eine Meldung zur Seite"
---
