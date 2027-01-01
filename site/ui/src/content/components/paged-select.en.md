---
lead: "One value out of a list the server hands out page by page, such as people or teams."
since: "0.9.2"
example: paged-select
accessibility:
  - term: "Focus"
    text: "It goes to the select when “Show more” or “Try again” goes away."
  - term: "Announced"
    text: "The number of loaded entries is announced after each page."
  - term: "Values"
    text: "Give `valueLabel` for a value that may stand on a later page. Otherwise the control says that it is not loaded yet."
rules:
  - do:
      code: '<PagedSelect valueLabel={owner.name} hasMore onMore={loadMore} … />'
      text: "The chosen name shows at once."
    dont:
      code: '<Select … /> <Button>Show more</Button>'
      text: "A select and a button that know nothing of each other."
related:
  - file: Select
    note: "a list that is there as a whole"
  - file: MultiSelect
    note: "several values"
  - file: Pagination
    note: "pages of a list on the page"
---
