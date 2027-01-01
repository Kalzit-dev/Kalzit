---
lead: "What a list or a page shows when there is nothing in it yet: what would be here, why it is empty, and the way on."
example: empty-state
accessibility:
  - term: "Region"
    text: "A `section` named by its title, which is a heading, so it can be found and read as one piece."
  - term: "Icon"
    text: "Only for the eyes; the title and the text say everything. It shows in a narrow place only, such as a phone or a panel."
  - term: "Action"
    text: "One action in the kit’s look: primary where the empty state leads the screen, secondary where the page header already holds the main action."
rules:
  - do:
      code: '<EmptyState title="No dashboards yet" action={{ label: "New dashboard", … }}>'
      text: "Say what would be here and offer the first step."
    dont:
      code: '<EmptyState title="No data">Nothing found.</EmptyState>'
      text: "Words that only repeat the emptiness."
  - do:
      code: 'action={{ label: "New dashboard", look: "secondary", … }}'
      text: "Secondary where the header already has the primary button."
    dont:
      code: 'action={{ label: "New dashboard" }}  // and the same primary button in the header'
      text: "A second primary button on the same screen."
related:
  - file: Skeleton
    note: "still loading"
  - file: Notice
    note: "a message about the page"
---
