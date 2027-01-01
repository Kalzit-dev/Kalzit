---
lead: "The round part of a picture that is kept: the picture moves under a fixed circle."
since: "0.9.2"
example: picture-crop
accessibility:
  - term: "Keyboard"
    text: "One tab stop: the arrow keys move the part, with Shift further, Page Up and Page Down make the picture larger and smaller. Say so in a text and name it with `describedBy`."
  - term: "Pointer"
    text: "Dragging moves the picture, with a mouse, a pen or a finger."
  - term: "Limits"
    text: "It only chooses: `square` is in pixels of the picture, and the caller cuts or sends it."
rules:
  - do:
      code: '<PictureCrop … /> <Field label="Size"><Slider … /></Field>'
      text: "A slider beside it, for those who do not know the keys."
    dont:
      code: 'smallest={1}'
      text: "A part of a few pixels, blurred in every size."
related:
  - file: FileButton
    note: "choosing the file before"
  - file: Avatar
    note: "where the part shows"
---

## CropPreview

The same part in the sizes of an avatar, beside a `PictureCrop`. It is decoration and hidden from
screen readers.
