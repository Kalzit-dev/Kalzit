---
lead: "Die eigenen Icons von Kalzit in einem Stil: ein feiner Strich auf einem quadratischen Raster, runde Enden, in der aktuellen Textfarbe. Größen und Bewegung kommen aus dem Kit."
example: icon
accessibility:
  - term: "Verborgen"
    text: "Ein Icon ist für Screenreader verborgen: Der Button, Link oder Text daneben sagt, was es bedeutet."
  - term: "Farbe"
    text: "Die aktuelle Textfarbe, damit es der Darstellung und dem Zustand seines Bedienelements folgt; nie das einzige Zeichen eines Zustands."
  - term: "Kleine Größe"
    text: "`size=\"small\"` nur für die Icons mit einer eigenen, einfacheren Zeichnung; die anderen werden nie kleiner als die Standardgröße gezeichnet."
  - term: "Bewegung"
    text: "`play` spielt die Bewegung eines Icons einmal nach einer Änderung, die die Person ausgelöst hat, nie beim Laden und nicht, wenn das System reduzierte Bewegung wünscht."
rules:
  - do:
      code: '<IconButton icon="trash" label="Löschen" />'
      text: "Ein Icon mit Worten, die sagen, was es tut."
    dont:
      code: '<button><Icon name="trash" /></button>'
      text: "Ein Icon allein in einem Button: Er hat keinen Namen."
related:
  - file: IconButton
    note: "ein Button nur mit Icon"
  - file: Button
    note: "ein Icon vor oder nach einem Label"
---
