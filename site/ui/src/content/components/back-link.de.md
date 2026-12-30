---
lead: "Der eine Weg zurück zur Seite darüber: ein leiser Link mit einem Zurück-Zeichen über dem Titel."
since: "0.9.2"
example: back-link
accessibility:
  - term: "Name"
    text: "Seine Worte nennen das Ziel: „Zurück zu den Mitgliedern“, nicht nur „Zurück“."
  - term: "Rolle und Name"
    text: "Ein echter Link mit einer Adresse, der sich also auch in einem neuen Tab öffnen lässt."
  - term: "Touch"
    text: "Auf Touch ist er so hoch, wie ein Ziel sein muss."
rules:
  - do:
      code: '<Page back={<BackLink link={{ to: "/admin/members" }}>Zurück zu den Mitgliedern</BackLink>} … />'
      text: "Zur Seite eine Ebene höher, die auch die Brotkrumen nennen."
    dont:
      code: '<Button icon="back" onClick={() => history.back()}>Zurück</Button>'
      text: "Ein Button, der im Verlauf zurückgeht, wohin auch immer."
related:
  - file: Breadcrumbs
    note: "der ganze Weg zur Seite"
  - file: Page
    note: "nimmt ihn als `back`"
---
