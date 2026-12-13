---
lead: "Die Ebene unter jedem Tooltip des Kits: fest über allem, von einem Anker aus platziert, damit weder sein Panel noch ein Nachbar ihn abschneiden oder verdecken."
example: floating-tooltip
accessibility:
  - term: "Für Screenreader verborgen"
    text: "Der Tooltip ist nur für die Augen. Die aufrufende Komponente gibt dieselben Worte auf anderem Weg: als Namen eines Bedienelements oder in der Live-Region eines Diagramms."
  - term: "Platzierung"
    text: "Platziert von `anchor` aus nach jedem Zeichnen, wenn die aufrufende Komponente `place` aufruft (der Zeiger hat sich bewegt), und wenn die Seite scrollt oder das Fenster seine Größe ändert. `null` verbirgt ihn."
  - term: "Anker"
    text: "Ein Punkt mit Abstand (der Zeiger über einem Diagramm) oder ein Bedienelement, das er benennt, darunter oder davor, wie der Platz es zulässt."
rules:
  - do:
      code: 'tooltip.current?.place();'
      text: "Einen neuen Platz erfragen, wenn sich der Zeiger bewegt, ohne neu zu zeichnen."
    dont:
      code: 'setPoint({ x, y });'
      text: "Ein neues Zeichnen bei jeder Zeigerbewegung über einem Diagramm."
  - do:
      code: '<IconButton icon="trash" label="Löschen" />'
      text: "Für den Namen eines Bedienelements die eigenen Tooltips des Kits."
    dont:
      code: '<FloatingTooltip …>Löschen</FloatingTooltip>'
      text: "Ein eigener Tooltip für einen Button: Das ist `IconButton` oder `WithTooltip`."
related:
  - file: IconButton
    note: "ein Button, dessen Label sein Tooltip ist"
  - file: Toggletip
    note: "ein Infotext, der offen bleiben kann"
---
