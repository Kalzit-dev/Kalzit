---
lead: "Code zum Lesen und Kopieren: eine Abfrage, ein Ausschnitt."
since: "0.9.2"
example: code-block
accessibility:
  - term: "Name"
    text: "`caption` benennt den Block. Ohne sie zeigt `labelledBy` auf ein Label außerhalb."
  - term: "Tastatur"
    text: "Ein Tabstopp nur, solange er scrollt, damit die Pfeiltasten ihn bewegen können. Kopieren und der Button für den Rest sind eigene Buttons."
  - term: "Vorlesen"
    text: "Der Code wird nie übersetzt und nie von selbst vorgelesen."
rules:
  - do:
      code: '<CodeBlock language="SQL" caption="Abfrage" copyLabel="Abfrage kopieren" code={query} />'
      text: "Ein Name, der sagt, was kopiert wird."
    dont:
      code: '<pre className="my-code">{query}</pre>'
      text: "Ein eigener Kasten, ohne Namen und ohne Kopieren."
related:
  - file: QueryPreview
    note: "die Abfrage in einem Dialog, der sie speichert"
  - file: EditorFrame
    note: "Code, der hier geschrieben wird"
  - file: Kbd
    note: "Tasten"
---
