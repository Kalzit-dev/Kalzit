---
lead: "Page by page through a long list: the previous and next page as quiet icon buttons around where the list stands."
example: pagination
accessibility:
  - term: "Landmark"
    text: "A `nav` named by `label`, such as “Audit log”, so several on a page can be told apart."
  - term: "Position"
    text: "Where the list stands is a polite live region: it is announced when it changes."
  - term: "Ends"
    text: "At the first or last page, and while a page loads, a button is marked `aria-disabled`, not disabled: the button just pressed keeps the focus."
  - term: "Unknown count"
    text: "Without `pageCount` it shows only the page, and `hasNext` says whether more follow."
rules:
  - do:
      code: '<Pagination … label="Audit log" />'
      text: "A name that says what is paged."
    dont:
      code: '<Pagination … />  <Pagination … />'
      text: "Lists on one page whose paging all sounds the same."
related:
  - file: List
    note: "the rows it pages through"
  - file: Table
    note: "the table it pages through"
---
