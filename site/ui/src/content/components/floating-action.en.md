---
lead: "One action that floats over the text it belongs to, such as “To the end” in a long chat. It leaves by itself when it is no longer needed."
since: "0.9.2"
example: floating-action
accessibility:
  - term: "Name"
    text: "The words on it are its name; they may change while it shows (“New answer”)."
  - term: "Focus"
    text: "When it leaves while the keyboard’s focus is on it, the focus goes to `focusAfter` and is not lost. After a click or a tap the focus is not moved."
  - term: "State"
    text: "With `visible={false}` it is not there: nothing to see, to reach or to read."
rules:
  - do:
      code: '<FloatingAction label="To the end" visible={scrolledUp} focusAfter={field} … />'
      text: "One action that matters only while the text is scrolled."
    dont:
      code: '<FloatingAction label="New dashboard" visible … />'
      text: "The page’s main action. It belongs into the title row."
related:
  - file: Page
    note: "actions of the whole page, in its title row"
  - file: Toaster
    note: "a note that something happened"
---
