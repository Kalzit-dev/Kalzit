---
lead: "One of a few ways to go on after something is done, over the whole width: an icon, a title, a sentence and an arrow."
since: "0.9.2"
example: next-step
accessibility:
  - term: "Role and name"
    text: "A button where it starts something, a link where it leads somewhere. Title and sentence are its name."
  - term: "Loading"
    text: "While `loading` it keeps the focus, and another press does nothing."
rules:
  - do:
      code: '<NextStepButton icon="explore" title="Look at your data" text="Open the new source in Explore" />'
      text: "Two or three ways, each with a sentence that says what it brings."
    dont:
      code: '<NextStepButton icon="check" title="Next" text="Go on" />'
      text: "The next page of a form. That is a `Button`."
related:
  - file: Button
    note: "one action, or the next page of a form"
  - file: ChoiceCard
    note: "a choice that is confirmed later"
  - file: EmptyState
    note: "nothing is there yet"
---

## NextStepContent

Icon, title, sentence and arrow alone, for a router `Link` with the class `nextStepClass`.

## NextStepButton

The whole step as a button, for a way that starts something here.
