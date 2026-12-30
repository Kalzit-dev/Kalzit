---
lead: "The two halves of a menu button whose look comes from its place, such as a workspace card or an account row: the box, and the button in it."
since: "0.9.2"
example: menu-anchor
accessibility:
  - term: "Keyboard"
    text: "A click opens and closes. Arrow down opens on the first entry, Arrow up on the last. Escape closes and the focus returns to the button."
  - term: "State"
    text: "The button says whether its menu is open (`aria-expanded`) and that it opens one (`aria-haspopup`)."
  - term: "Pointer"
    text: "A press outside the box closes the menu."
rules:
  - do:
      code: '<MenuTrigger menu={menu} className="workspace-card">…</MenuTrigger>'
      text: "A button with a look the kit does not have."
    dont:
      code: '<MenuTrigger menu={menu}><Icon name="more" /></MenuTrigger>'
      text: "The usual “more” button. That is a `ToolbarMenu`."
related:
  - file: ToolbarMenu
    note: "a button with the kit’s look and its menu in one"
  - file: Menu
    note: "the menu and its entries"
  - file: DialogTrigger
    note: "the same for a button that opens a dialog"
---

## MenuTrigger

The button. It takes what `useMenuButton()` returns as `menu`; the place gives it its look and its size on touch.
