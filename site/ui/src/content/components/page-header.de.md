---
lead: "Der Kopf einer Seite: ihr Titel, ein Satz, eine Hauptaktion und der Rest in einem Menü. `Page` bringt ihn schon mit."
since: "0.9.2"
example: page-header
accessibility:
  - term: "Überschrift"
    text: "Der Titel ist die einzige `h1` der Seite. Mit `titleHidden` wird er nur vorgelesen, wo die obere Leiste den Namen zeigt."
  - term: "Menü"
    text: "Der Rest steht hinter „…“, vor der Hauptaktion, mit eigenem Namen."
rules:
  - do:
      code: 'action={<Button variant="primary">Einladen</Button>}'
      text: "Das eine, wofür man kommt."
    dont:
      code: 'action={<><Button>Exportieren</Button><Button>Kopieren</Button><Button>Einladen</Button></>}'
      text: "Drei Aktionen nebeneinander. Zwei gehören in `menu`."
related:
  - file: Page
    note: "die ganze Seite, mit diesem Kopf"
  - file: Card
    note: "ein Abschnitt mit eigener Aktion"
  - file: BackLink
    note: "der Weg zurück über dem Titel"
---
