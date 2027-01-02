---
lead: "A quiet button that opens a menu of actions. Use it where a toolbar or a row has more actions than room."
example: toolbar-menu
accessibility:
  - term: "Pattern"
    text: "The menu button pattern: the button has `aria-haspopup` and `aria-expanded`, the menu is a `role=\"menu\"` with the same label."
  - term: "Keyboard"
    text: "Enter and Space open it at the first entry, Arrow Down and Arrow Up at the first or the last. Arrow keys, Home, End and first letters move. Escape and Tab close it."
  - term: "Focus"
    text: "Goes to the first entry on open; unavailable entries keep their place in the order. Back to the button after a choice or on Escape."
  - term: "Something is set"
    text: "`active` gives the button a quiet fill while something in its menu is set; the label says what (`Panel: Revenue`)."
  - term: "Unavailable entries"
    text: "An entry with `reason` stays in the menu, says why it is not available, and does nothing."
rules:
  - do:
      code: '{ key: "move", label: "Move", disabled: true, reason: "Needs the editor role" }'
      text: "Keep an entry that is not allowed, and say why."
    dont:
      code: 'entries.filter((entry) => allowed(entry))'
      text: "Entries that vanish without a word, so the person searches for them."
  - do:
      code: '<ToolbarMenu label="Create" icon="plus" text="Create" appearance="button" … />'
      text: "Words on the button where the actions are the point of the place."
    dont:
      code: '<ToolbarMenu label="Menu" icon="more" … />'
      text: "A label that says nothing about what is inside."
related:
  - file: MenuSheet
    note: "a long menu on a phone"
  - file: Menu
    note: "the menu and its entries"
  - file: ContextMenu
    note: "the same entries on a right click"
  - file: IconButton
    note: "one action as an icon"
---
