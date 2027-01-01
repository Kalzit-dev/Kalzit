---
lead: "One of two to four ways to go on, as a card with a sentence each. It stands in a `RadioGroup`."
since: "0.9.2"
example: choice-card
accessibility:
  - term: "Role and name"
    text: "A radio button of its group. `label` is its name, `description` is read after it."
  - term: "Keyboard"
    text: "One tab stop for the group; the arrow keys move and choose."
  - term: "Pointer"
    text: "The whole card is the target. With `onConfirm` a double click chooses and goes on; the dialog’s button does the same for the keyboard."
  - term: "Look"
    text: "The chosen card has a check and a quiet fill, never a colored frame."
rules:
  - do:
      code: '<ChoiceCard value="passkey" label="Passkey" description="Your device confirms …" />'
      text: "A sentence that helps to decide."
    dont:
      code: '<ChoiceCard value="csv" label="CSV" />'
      text: "A plain word needs no card. Use a `Radio`."
related:
  - file: Radio
    note: "plain choices in a form"
  - file: ActionTile
    note: "a tile that does something at once"
  - file: SwatchGroup
    note: "one color out of a few"
---

## PictureTile

A choice that is judged by its look, such as a theme: a picture, the name under it and a check when it is chosen. The `columns` of the group lay the tiles out, `layout="row"` puts the picture beside the words for a narrow list, and `layout="small"` shows many small pictures without a frame.

A tile that cannot be chosen now is `unavailable`: it is still reached with the keyboard, its `hint` says why, and an `action` below it may help. A `badge` stands after the name.
