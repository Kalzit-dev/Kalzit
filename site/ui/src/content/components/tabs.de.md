---
lead: "Ansichten einer Seite nebeneinander, eine zur Zeit sichtbar. Der gewählte Reiter hat eine leise Tönung und mehr Gewicht, nie eine Akzentlinie."
example: tabs
accessibility:
  - term: "Muster"
    text: "Das Muster Tabs: eine `tablist`, benannt durch `label`, jeder Reiter über `idBase` mit seinem Bereich verbunden."
  - term: "Tastatur"
    text: "Pfeiltasten, Pos1 und Ende bewegen zwischen den Reitern und wählen sofort; Tab geht weiter in den Bereich."
  - term: "Wenig Platz"
    text: "Auf dem Telefon bleiben die Reiter in einer Zeile. Wo sie nicht passen, tritt eine Auswahl an ihre Stelle: Sie zeigt den gewählten Reiter und listet alle mit ihren Anzahlen."
  - term: "Anzahlen"
    text: "Eine Anzahl nach dem Label sind gedämpfte Ziffern, nie ein farbiges Badge."
rules:
  - do:
      code: '<Tabs label="Datenquelle" … />'
      text: "Ansichten derselben Sache: ihre Einstellungen, ihre Abfragen, ihre Regeln."
    dont:
      code: '<Tabs … tabs={[next, back]} />'
      text: "Schritte eines Ablaufs, die in einer Reihenfolge erledigt werden müssen."
  - do:
      code: '<TabLinks label="Verwaltung" items={…} />'
      text: "Reiter, die eigene Seiten sind, jede mit ihrer Adresse."
    dont:
      code: '<Tabs … onChange={(key) => navigate(key)} />'
      text: "Reiter, die eine andere Seite laden: Zurück und Links arbeiten dann nicht wie erwartet."
related:
  - file: SegmentedControl
    note: "die Wahl eines Werts, nicht einer Ansicht"
  - file: Breadcrumbs
    note: "wo eine Seite liegt"
---

## TabLinks

Reiter, die Seiten sind: eine benannte Navigation aus Links im Aussehen der Reiter. Die aktuelle Seite trägt `aria-current="page"` mit derselben leisen Tönung und demselben Gewicht wie ein gewählter Reiter. Tab bewegt zwischen ihnen wie zwischen Links. Für Ansichten innerhalb einer Seite nimm `Tabs`.

## TabPanel

Der Bereich des gewählten Reiters eines `Tabs` mit derselben `idBase`.
