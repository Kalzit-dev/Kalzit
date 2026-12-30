---
lead: "One key cap for a key named in running text, a tooltip or a hint. A whole shortcut with its modifiers is `Keys`, which is made of these."
example: kbd
accessibility:
  - term: "Element"
    text: "The `kbd` element, so the key is marked as keyboard input."
  - term: "Words"
    text: "The key’s own name as the keyboard shows it (“Esc”, “Enter”); the sentence around it says what it does."
rules:
  - do:
      code: 'Press <Kbd>Esc</Kbd> to close the panel.'
      text: "A key in a sentence that says what it does."
    dont:
      code: '<Kbd>Ctrl</Kbd>+<Kbd>K</Kbd>'
      text: "A shortcut put together by hand: `Keys` shows it in the system’s own spelling."
related:
  - file: IconButton
    note: "a button that shows its shortcut"
  - file: Hint
    note: "the line a key often stands in"
---
