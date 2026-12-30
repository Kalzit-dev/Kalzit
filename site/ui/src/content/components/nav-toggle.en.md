---
lead: "A button that shows and hides navigation: the sidebar, the drawer on a phone, the pages of a group. Its look comes from its place."
since: "0.9.2"
example: nav-toggle
accessibility:
  - term: "Name"
    text: "`label` says what it shows, such as “Pages under Dashboards”. It stays the same; the state says whether it is open."
  - term: "State"
    text: "`expanded` becomes `aria-expanded`. `dialog` says that the part opens over the page."
  - term: "Touch"
    text: "The place brings the look, and with it 44 px on touch."
rules:
  - do:
      code: '<NavToggle label="Sidebar" expanded={open} controls={id}>…</NavToggle>'
      text: "One name for both states."
    dont:
      code: '<NavToggle label={open ? "Close" : "Open"} expanded={open}>…</NavToggle>'
      text: "A name that changes with the state. A screen reader then says “Close, expanded”."
related:
  - file: Disclosure
    note: "content on the page that opens"
  - file: IconButton
    note: "an icon that does something else"
  - file: TreeToggle
    note: "the chevron of a row in a tree"
---
