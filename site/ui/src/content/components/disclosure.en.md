---
lead: "Content that opens on demand, such as advanced options. The browser’s own details element, with a quiet chevron that turns when open."
example: disclosure
variantNotes:
  - name: DisclosureSection
    since: "0.9.2"
    text: "A part of a form under a heading, see below."
  - name: DisclosureButton
    since: "0.9.2"
    text: "The line that opens a part laid out elsewhere, see below."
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

## DisclosureSection

A part of a form under a heading that opens and closes, with a `summary` that says what it holds while it is closed. The caller holds `open`. `size="small"` for a narrow pane.

## DisclosureButton

Only the line that opens a part laid out elsewhere, such as the rows of a grid. A button with `aria-expanded`. Where the content unfolds right below in one block, use `Disclosure` or `DisclosureSection`.
