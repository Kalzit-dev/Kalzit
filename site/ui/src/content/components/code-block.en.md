---
lead: "Code to read and copy: a query, a snippet."
since: "0.9.2"
example: code-block
accessibility:
  - term: "Name"
    text: "`caption` names the block. Without one, `labelledBy` points at a label outside."
  - term: "Keyboard"
    text: "A tab stop only while it scrolls, so the arrow keys can move it. Copy and the button for the rest are buttons of their own."
  - term: "Reading"
    text: "The code is never translated and never read out by itself."
rules:
  - do:
      code: '<CodeBlock language="SQL" caption="Query" copyLabel="Copy query" code={query} />'
      text: "A name that says what is copied."
    dont:
      code: '<pre className="my-code">{query}</pre>'
      text: "A box of its own, without a name and without Copy."
related:
  - file: QueryPreview
    note: "the query in a dialog that saves it"
  - file: EditorFrame
    note: "code that is written here"
  - file: Kbd
    note: "keys"
---
