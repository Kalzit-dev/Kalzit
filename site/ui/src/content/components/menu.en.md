---
lead: "A list of actions or choices for one thing. It opens from a ToolbarMenu or as a ContextMenu; the entries are the same in both."
example: menu
accessibility:
  - term: "Roles"
    text: "`role=\"menu\"` named by `label`; items are `menuitem`, `menuitemradio` or `menuitemcheckbox` with `aria-checked`."
  - term: "Keyboard"
    text: "Arrow keys move round the list, Home and End go to the ends, first letters jump. Items are not in the tab order; Tab leaves the menu."
  - term: "Unavailable items"
    text: "An item with `reason` stays, is `aria-disabled`, says why in its title, and does nothing."
  - term: "Danger"
    text: "`danger` gives the item the danger color; its words still say what happens."
rules:
  - do:
      code: '{ key: "delete", label: "Delete", icon: "trash", danger: true, onSelect: … }'
      text: "The destructive item last, after a separator."
    dont:
      code: '{ key: "delete", label: "Delete", … }, { key: "open", label: "Open", … }'
      text: "Delete first, where a quick choice lands."
  - do:
      code: '{ kind: "radio", key: "compact", label: "Compact", checked: true, … }'
      text: "A choice of one value as radio items in a group."
    dont:
      code: '{ key: "compact", label: "✓ Compact", … }'
      text: "A check mark written into the label: a screen reader does not hear it as chosen."
related:
  - file: ToolbarMenu
    note: "opens a menu from a button"
  - file: ContextMenu
    note: "opens a menu where it is asked for"
  - file: Select
    note: "a value from a list, not an action"
---

## MenuItemContent

What an item shows: the icon or check slot, the label and a description, and its keys or a note. For a custom item that still looks like the others.

## MenuItem

One item: an action, or with `kind` a radio or check item. With `reason` it is shown but not available, and says why. `name` gives an accessible name that names what it acts on.

## MenuSeparator

A line between groups of items.

## MenuHeading

A quiet heading over the items that follow; not itself an item.

## MenuGroup

Items that belong together under a label, such as the radio items of one choice.

## MenuAccount

Who or what the menu is about, above its items: a name and a quieter second line.

## MenuEntries

Draws a list of entries as menu items, the same list `ToolbarMenu` and `ContextMenu` take. `onChosen` runs before an entry’s own action and says whether the focus goes back.
