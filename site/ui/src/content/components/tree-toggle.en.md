---
lead: "The chevron that opens and closes a row of a tree, in rows of a fixed height."
since: "0.9.2"
example: tree-toggle
accessibility:
  - term: "Keyboard"
    text: "It is no tab stop. The row has the focus and `aria-expanded`, and the arrow keys of the tree open and close it."
  - term: "Name"
    text: "`label` says what a press does now: “Open checkout”."
  - term: "Pointer"
    text: "Its target reaches past the chevron and moves nothing. A press does not choose the row."
rules:
  - do:
      code: '<div role="row" aria-expanded={open} tabIndex={0}><TreeToggle … /> checkout</div>'
      text: "In a row that has the focus and the state."
    dont:
      code: '<TreeToggle label="Advanced options" … />'
      text: "Alone on a page, where no key reaches it. That is a `Disclosure`."
related:
  - file: Disclosure
    note: "content that opens, with its own tab stop"
  - file: NavToggle
    note: "shows the pages of a group in the navigation"
---

## TreeLeaf

The room of a `TreeToggle` in a row with nothing to open, so all names stay in line.
