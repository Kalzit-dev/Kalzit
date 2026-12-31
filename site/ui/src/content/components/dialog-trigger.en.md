---
lead: "A button that opens a dialog and brings no look of its own, such as the search opener of the top bar, which looks like a field."
since: "0.9.2"
example: dialog-trigger
accessibility:
  - term: "Role and name"
    text: "A button with `aria-haspopup=\"dialog\"`, named by what stands in it."
  - term: "Focus"
    text: "When the dialog closes, the focus returns to the button."
  - term: "Touch"
    text: "The place brings the look, and with it 44 px on touch."
rules:
  - do:
      code: '<DialogTrigger className="top-bar__search" onOpen={openSearch}>…</DialogTrigger>'
      text: "A place with a look the kit has no button for."
    dont:
      code: '<DialogTrigger className="my-button" onOpen={open}>Edit</DialogTrigger>'
      text: "A usual button drawn by hand. `Button` opens dialogs too."
related:
  - file: Button
    note: "a button with the kit’s look"
  - file: MenuAnchor
    note: "the same for a button that opens a menu"
  - file: Dialog
    note: "the dialog itself"
---
