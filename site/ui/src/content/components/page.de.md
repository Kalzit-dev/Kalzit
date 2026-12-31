---
lead: "Der Körper einer Seite in der Oberfläche der App: eine h1 mit optionaler Einleitung, die Aktionen der Seite rechts, dann der Inhalt."
example: page
accessibility:
  - term: "Überschrift"
    text: "Die Seite hat eine `h1`, ihren Titel; Abschnitte darin beginnen bei `h2`."
  - term: "Aktionen"
    text: "`PageActions` darf überall darin stehen, neben der Liste, die über sie entscheidet; es zeigt sie im Kopf, in der Lesereihenfolge nach dem Titel."
  - term: "Breite"
    text: "Die Seite endet an der Inhaltsbreite, so bleiben ihre Aktionen nah an dem, worauf sie wirken. `width=\"full\"` ist für Zeichenflächen und Galerien, die das ganze Fenster nutzen."
rules:
  - do:
      code: '<Page title="Datenquellen" lead="Woher Kalzit Daten liest.">'
      text: "Ein Titel, der die Seite benennt, und eine Einleitung, die sagt, wofür sie ist."
    dont:
      code: '<Page title="Datenquellen"><h1>Datenquellen</h1>…'
      text: "Eine zweite h1 darin."
  - do:
      code: '<PageActions><Button variant="primary">Datenquelle hinzufügen</Button></PageActions>'
      text: "Die eine primäre Aktion der Seite in ihrem Kopf."
    dont:
      code: '<PageActions><Button variant="primary">Hinzufügen</Button><Button variant="primary">Importieren</Button></PageActions>'
      text: "Mehrere primäre Aktionen nebeneinander."
related:
  - file: Breadcrumbs
    note: "wo die Seite liegt"
  - file: Card
    note: "die Gruppen auf einer Seite"
  - file: EmptyState
    note: "eine Seite, in der noch nichts ist"
---

## PageActions

Buttons und Links für die Seite als Ganzes, etwa Hinzufügen oder Papierkorb, rechts von ihrer Überschrift gezeigt. Gezeichnet wird es dort, wo die Liste steht, die über sie entscheidet.
