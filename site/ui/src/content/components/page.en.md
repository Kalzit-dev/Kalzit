---
lead: "The body of a page in the app shell: one h1 with an optional lead line, the page’s actions on the right, then the content."
example: page
accessibility:
  - term: "Heading"
    text: "The page has one `h1`, its title; sections inside start at `h2`."
  - term: "Actions"
    text: "`PageActions` may stand anywhere inside, next to the list that decides them; it shows them in the header, after the title in the reading order."
  - term: "Width"
    text: "The page stops at the content width, so its actions stay near what they act on. `width=\"full\"` is for canvases and galleries that use the whole window."
rules:
  - do:
      code: '<Page title="Data sources" lead="Where Kalzit reads data from.">'
      text: "A title that names the page, and a lead that says what it is for."
    dont:
      code: '<Page title="Data sources"><h1>Data sources</h1>…'
      text: "A second h1 inside."
  - do:
      code: '<PageActions><Button variant="primary">Add data source</Button></PageActions>'
      text: "The page’s one primary action in its header."
    dont:
      code: '<PageActions><Button variant="primary">Add</Button><Button variant="primary">Import</Button></PageActions>'
      text: "Several primary actions side by side."
related:
  - file: Breadcrumbs
    note: "where the page lies"
  - file: Card
    note: "the groups on a page"
  - file: EmptyState
    note: "a page with nothing in it yet"
---

## PageActions

Buttons and links for the page as a whole, such as Add or Trash, shown on the right of its heading. It is rendered where the list that decides them is.
