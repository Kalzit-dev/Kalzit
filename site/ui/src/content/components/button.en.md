---
lead: "An action in words. Use primary once per view, and secondary or a quieter variant for everything else."
example: button
variants: button-variants
variantNotes:
  - name: bar
    since: "0.8.8"
    text: "A bar in a chart. It fills the height of its row and has no look of its own."
accessibility:
  - term: "Role and name"
    text: "A `<button type=\"button\">`. Its text is its name. For an action with only an icon, use `IconButton` with `label`."
  - term: "Keyboard"
    text: "Enter and Space trigger it. A form submits only through `type=\"submit\"`."
  - term: "Loading"
    text: "`aria-busy` and `aria-disabled`. The button keeps the focus and stays in the tab order. A second click does nothing."
  - term: "Focus"
    text: "A neutral ring, only on `:focus-visible`: 2 px wide, 2 px away."
  - term: "Forced colors"
    text: "The button takes the system’s colors. The word always carries the meaning, never the fill alone."
rules:
  - do:
      example: button-do
      text: "One main action per view. Its word says what happens."
    dont:
      example: button-dont
      text: "Several primary buttons side by side. Or a word like “OK” that says nothing."
  - do:
      code: '<Button variant="ghost" className="row__end">'
      text: "`className` only sets the place."
    dont:
      code: '<button className="button button--primary">'
      text: "A raw element with the kit’s classes. The check `kit.test.ts` rejects it."
related:
  - file: IconButton
    note: "an action as an icon"
  - file: ToolbarMenu
    note: "several actions behind one button"
  - label: "Patterns: forms, dialogs"
---

## LinkButton

A link that looks like a button: it goes somewhere, such as a download or another site, instead of doing something. Links inside the app use the router’s `<Link>` with `buttonClass`.
