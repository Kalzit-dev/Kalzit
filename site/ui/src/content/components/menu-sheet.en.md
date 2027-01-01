---
lead: "A long menu on a phone: an icon button that opens its entries as a sheet from below, instead of a menu that runs past the window."
example: menu-sheet
accessibility:
  - term: "Role and name"
    text: "The button and the sheet carry the same `label`. Inside is a `role=\"menu\"` with the kit’s menu entries."
  - term: "Keyboard"
    text: "Arrow keys, Home, End and first letters move between the entries. Tab goes to the sheet’s Close button and back."
  - term: "Closing"
    text: "A choice, the X, Escape, Back or a tap beside it close the sheet. The focus returns to the button."
rules:
  - do:
      code: 'usePhone() ? <MenuSheet … /> : <ToolbarMenu … />'
      text: "Only on a phone. A wide window keeps the menu at its button."
    dont:
      code: '<MenuSheet label="More" icon="more" entries={[rename, remove]} />'
      text: "A sheet for two entries: that is a `ToolbarMenu`."
related:
  - file: ToolbarMenu
    note: "a menu at its button"
  - file: Drawer
    note: "a sheet with other content than a menu"
---
