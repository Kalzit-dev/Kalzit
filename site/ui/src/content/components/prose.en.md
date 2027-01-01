---
lead: "Running text to read, above all an answer that a model wrote: one measure, one size, quiet lists and code."
since: "0.9.2"
example: prose
accessibility:
  - term: "Announced"
    text: "With `announce=\"sentences\"` a text that arrives is read politely, sentence by sentence, without its code."
  - term: "Limits"
    text: "`text` is Markdown and never HTML. Markup in it stands there as characters, and no picture is loaded."
  - term: "Keyboard"
    text: "Code and tables are tab stops while they are wider than the text."
rules:
  - do:
      code: '<Prose text={answer} streaming={running} />'
      text: "Text nobody here wrote goes in as `text`."
    dont:
      code: '<div dangerouslySetInnerHTML={{ __html: answer }} />'
      text: "Text of a model as HTML. It could load or run anything."
  - do:
      code: '<Prose text={comment.text} mention={nameOf} />'
      text: "What people write to each other gets `mention`: mentions become names, line breaks stay, links open a new tab."
    dont:
      code: '<Prose text={answer} mention={nameOf} />'
      text: "`mention` for a model's text. Its links that leave stay text."
related:
  - file: CodeBlock
    note: "code alone"
  - file: Hint
    note: "one quiet line"
  - file: ResultFrame
    note: "a table or chart in the text"
---
