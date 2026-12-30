---
lead: "Content that opens on demand, such as advanced options. The browser’s own details element, with a quiet chevron that turns when open."
example: disclosure
accessibility:
  - term: "Element"
    text: "A native `details` with its `summary`, so Enter and Space open it and screen readers say expanded or collapsed, as everywhere."
  - term: "Found by search"
    text: "The content stays in the page while closed, so the browser’s search finds it and opens it."
  - term: "Look"
    text: "The summary is drawn by the app’s rule for every text disclosure, so they all look alike."
rules:
  - do:
      code: '<Disclosure summary="Advanced options">…</Disclosure>'
      text: "Settings most people never need, out of the way."
    dont:
      code: '<Disclosure summary="Connection">…the address…</Disclosure>'
      text: "Something everyone needs, hidden."
related:
  - file: Field
    note: "the settings inside"
  - file: Card
    note: "a group that is always open"
---
