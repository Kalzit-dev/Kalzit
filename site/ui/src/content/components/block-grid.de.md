---
lead: "Setzt Blöcke über die ganze Breite auf das Raster der Dashboards: 24 Spalten, auf dem Telefon eine."
since: "0.9.2"
example: block-grid
accessibility:
  - term: "Reihenfolge"
    text: "Die Blöcke stehen in der Seite, wie man sie liest: von oben nach unten und von links nach rechts. Auf dem Telefon ist das die Reihenfolge der einen Spalte."
  - term: "Plätze"
    text: "Die Höhe eines Blocks kommt von seinem Platz; so bewegt sich nichts, während die Blöcke laden."
rules:
  - do:
      code: '{(block) => <StartBlock title={block.title}>…</StartBlock>}'
      text: "Ein Block je Platz; er füllt ihn."
    dont:
      code: '<div style={{ gridTemplateColumns: "1fr 2fr" }}>…</div>'
      text: "Eigene Spalten, die keine andere Seite hat."
related:
  - file: StartBlock
    note: "der Block, der einen Platz füllt"
  - file: Page
    note: "die Seite darum, mit `width=\"full\"`"
---
