---
lead: "Ein Rahmen um einen Editor und das, was dazugehört: Umschalter und Aktionen oben, der Text und ein Fuß mit Zustand und Hilfe."
since: "0.9.2"
example: editor-frame
accessibility:
  - term: "Beschreibung"
    text: "Zeige mit dem `aria-describedby` des Felds auf `helpId` und `errorId`, damit Hilfe und Fehler mit ihm vorgelesen werden."
  - term: "Fokus"
    text: "Der Text hat keinen eigenen Rahmen; die Linie des Rahmens zeigt den Fokus."
  - term: "Tastatur"
    text: "Die Hilfe öffnet sich mit einem Button, den `helpLabel` benennt."
rules:
  - do:
      code: '<EditorFrame help="Strg+Eingabe führt die Abfrage aus." helpLabel="Hilfe zum Editor">…</EditorFrame>'
      text: "Die dauerhafte Hilfe hinter einem leisen Button."
    dont:
      code: '<Hint>…</Hint> <Hint>…</Hint> <Hint>…</Hint>'
      text: "Drei Zeilen Hilfe unter jedem Editor."
related:
  - file: CodeBlock
    note: "Code zum Lesen"
  - file: Composer
    note: "eine Nachricht zum Senden"
  - file: Field
    note: "eine `Textarea` mit Label"
---
