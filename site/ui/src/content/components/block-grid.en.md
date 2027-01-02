---
lead: "Places blocks over the whole width on the grid of the dashboards: 24 columns, one column on a phone."
since: "0.9.2"
example: block-grid
accessibility:
  - term: "Order"
    text: "The blocks stand in the page in the order one reads them, from top to bottom and left to right. On a phone that is the order of the one column."
  - term: "Places"
    text: "A block's height comes from its place, so nothing moves while the blocks load."
rules:
  - do:
      code: '{(block) => <StartBlock title={block.title}>…</StartBlock>}'
      text: "One block per place; it fills it."
    dont:
      code: '<div style={{ gridTemplateColumns: "1fr 2fr" }}>…</div>'
      text: "Columns of its own, which no other page has."
related:
  - file: StartBlock
    note: "the block that fills a place"
  - file: Page
    note: "the page around it, with `width=\"full\"`"
---
