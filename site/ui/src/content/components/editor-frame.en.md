---
lead: "One frame around an editor and what belongs to it: a switch and actions above, the text, and a foot with its state and its help."
since: "0.9.2"
example: editor-frame
accessibility:
  - term: "Description"
    text: "Point the field’s `aria-describedby` at `helpId` and `errorId`, so help and error are read with it."
  - term: "Focus"
    text: "The text has no frame of its own; the frame’s line shows the focus."
  - term: "Keyboard"
    text: "The help opens from a button named by `helpLabel`."
rules:
  - do:
      code: '<EditorFrame help="Ctrl+Enter runs the query." helpLabel="Editor help">…</EditorFrame>'
      text: "The lasting help behind one quiet button."
    dont:
      code: '<Hint>…</Hint> <Hint>…</Hint> <Hint>…</Hint>'
      text: "Three lines of help under every editor."
related:
  - file: CodeBlock
    note: "code to read"
  - file: Composer
    note: "a message to send"
  - file: Field
    note: "a `Textarea` with a label"
---
