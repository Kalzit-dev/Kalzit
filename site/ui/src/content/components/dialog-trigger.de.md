---
lead: "Ein Button, der einen Dialog öffnet und kein eigenes Aussehen mitbringt, etwa der Sucheinstieg der oberen Leiste, der wie ein Feld aussieht."
since: "0.9.2"
example: dialog-trigger
accessibility:
  - term: "Rolle und Name"
    text: "Ein Button mit `aria-haspopup=\"dialog\"`, benannt durch das, was darin steht."
  - term: "Fokus"
    text: "Schließt sich der Dialog, kehrt der Fokus zum Button zurück."
  - term: "Touch"
    text: "Die Stelle bringt das Aussehen mit und damit auch 44 px auf Touch."
rules:
  - do:
      code: '<DialogTrigger className="top-bar__search" onOpen={openSearch}>…</DialogTrigger>'
      text: "Eine Stelle mit einem Aussehen, für das das Kit keinen Button hat."
    dont:
      code: '<DialogTrigger className="my-button" onOpen={open}>Bearbeiten</DialogTrigger>'
      text: "Ein üblicher Button, von Hand gezeichnet. Auch `Button` öffnet Dialoge."
related:
  - file: Button
    note: "ein Button im Aussehen des Kits"
  - file: MenuAnchor
    note: "dasselbe für einen Button, der ein Menü öffnet"
  - file: Dialog
    note: "der Dialog selbst"
---
