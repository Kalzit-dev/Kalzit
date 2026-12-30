---
lead: "“Skip to content”: the first stop of the keyboard on a page. It leads past the navigation and is out of sight until it has the focus."
since: "0.9.2"
example: skip-link
accessibility:
  - term: "Keyboard"
    text: "The first tab stop. Enter moves the focus to `target`, the page’s `main` with `tabIndex={-1}`."
  - term: "Role and name"
    text: "A button, not a link to “#content”, so the browser’s history gets no extra entry."
rules:
  - do:
      code: '<SkipLink target={main}>Skip to content</SkipLink>'
      text: "Once per layout, before everything else."
    dont:
      code: '<main><SkipLink … /></main>'
      text: "Inside the content, where there is nothing left to skip."
related:
  - file: NavToggle
    note: "shows and hides the navigation"
  - file: Page
    note: "the content it leads to"
---
