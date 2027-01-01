---
lead: "A button with a menu of its variants beside it, joined into one control: Save with “Save as…”, Refresh with its interval."
since: "0.9.2"
example: split-button
accessibility:
  - term: "Name"
    text: "Two names: the words of the button, and `menuLabel` for the menu half, such as “More ways to save”."
  - term: "Keyboard"
    text: "Two tab stops. The second opens the menu; the arrow keys move in it, Escape closes it and the focus returns."
  - term: "State"
    text: "The menu keeps working while the button is disabled, so another way stays open."
rules:
  - do:
      code: '<SplitButton menuLabel="More ways to save" entries={waysToSave} onClick={save}>Save</SplitButton>'
      text: "The usual action on the button, its variants in the menu."
    dont:
      code: '<SplitButton menuLabel="More" entries={[exportFile, remove]}>Save</SplitButton>'
      text: "Actions in the menu that have nothing to do with the button."
related:
  - file: Button
    note: "an action without variants"
  - file: ToolbarMenu
    note: "several actions, none of them the usual one"
---
