---
lead: "Fließtext zum Lesen, vor allem eine Antwort, die ein Modell geschrieben hat: eine Zeilenlänge, eine Größe, ruhige Listen und Code."
since: "0.9.2"
example: prose
accessibility:
  - term: "Ansage"
    text: "Mit `announce=\"sentences\"` wird ein ankommender Text ruhig vorgelesen, Satz für Satz, ohne seinen Code."
  - term: "Grenzen"
    text: "`text` ist Markdown und nie HTML. Markup darin steht als Zeichen da, und kein Bild wird geladen."
  - term: "Tastatur"
    text: "Code und Tabellen sind Tab-Halte, solange sie breiter als der Text sind."
rules:
  - do:
      code: '<Prose text={answer} streaming={running} />'
      text: "Text, den niemand hier geschrieben hat, kommt als `text` hinein."
    dont:
      code: '<div dangerouslySetInnerHTML={{ __html: answer }} />'
      text: "Text eines Modells als HTML. Er könnte alles laden oder ausführen."
related:
  - file: CodeBlock
    note: "Code allein"
  - file: Hint
    note: "eine leise Zeile"
  - file: ResultFrame
    note: "eine Tabelle oder ein Diagramm im Text"
---
