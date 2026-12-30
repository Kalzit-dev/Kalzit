---
lead: "Views of one page side by side, one shown at a time. The chosen tab has a quiet tint and a stronger weight, never an accent line."
example: tabs
accessibility:
  - term: "Pattern"
    text: "The tabs pattern: a `tablist` named by `label`, each tab tied to its panel through `idBase`."
  - term: "Keyboard"
    text: "Arrow keys, Home and End move between the tabs and choose at once; Tab goes on into the panel."
  - term: "Narrow room"
    text: "On a phone the tabs stay on one line. Where they do not fit, one select takes their place: it shows the chosen tab and lists all of them with their counts."
  - term: "Counts"
    text: "A count after a label is muted digits, never a colored badge."
rules:
  - do:
      code: '<Tabs label="Data source" … />'
      text: "Views of the same thing: its settings, its queries, its rules."
    dont:
      code: '<Tabs … tabs={[next, back]} />'
      text: "Steps of a flow that must be done in order."
  - do:
      code: '<TabLinks label="Administration" items={…} />'
      text: "Tabs that are pages of their own, each with its address."
    dont:
      code: '<Tabs … onChange={(key) => navigate(key)} />'
      text: "Tabs that load another page: Back and links no longer work as expected."
related:
  - file: SegmentedControl
    note: "a choice of a value, not of a view"
  - file: Breadcrumbs
    note: "where a page lies"
---

## TabLinks

Tabs that are pages: a named navigation of links in the tab look. The current page is marked `aria-current="page"` with the same quiet tint and weight as a chosen tab. Tab moves between them, as between links. For views inside one page use `Tabs`.

## TabPanel

The panel of the chosen tab of a `Tabs` with the same `idBase`.
