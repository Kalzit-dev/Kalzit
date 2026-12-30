---
lead: "Das Logo des Typs einer Datenquelle oder sein Zeichen, in einer kleinen Kachel."
since: "0.9.2"
example: source-mark
accessibility:
  - term: "Name"
    text: "Neben dem Namen der Quelle ist es Schmuck. Wo es allein steht, wird `label` vorgelesen."
  - term: "Aussehen"
    text: "Logos behalten ihre Markenfarbe auf einer hellen Kachel. In der Darstellung Hoher Kontrast nehmen sie die Textfarbe an."
rules:
  - do:
      code: '<SourceMark type="postgres" size="small" /> Bestellungen'
      text: "Schmuck neben einem Namen."
    dont:
      code: '<SourceMark type="postgres" />'
      text: "Allein und ohne `label`: Niemand kann es vorlesen."
related:
  - file: Icon
    note: "die Zeichnungen des Kits"
  - file: Avatar
    note: "eine Person"
---
