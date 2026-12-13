---
lead: "A raised, framed box for a group of settings, rows or facts. With a title it is a labelled section."
example: card
accessibility:
  - term: "Section"
    text: "With a title, or named with `aria-labelledby` or `aria-label`, it is a `section` and found among the page’s regions; otherwise a plain `div`."
  - term: "Heading level"
    text: "`titleAs` sets the title’s level within the page: `h3` by default, `h2` where the cards are the page’s sections."
  - term: "Title line"
    text: "`headerEnd` holds a state or an action at its end; `headerSearch` a compact search over the card’s rows, which takes its own line on a phone."
rules:
  - do:
      code: '<Card title="Sign-in" headerEnd={<Badge tone="quiet">On</Badge>} padded>'
      text: "A group with its name and state in the title line."
    dont:
      code: '<Card><Card>…</Card></Card>'
      text: "A card in a card."
  - do:
      code: '<Card title="Members"><List flush>…</List></Card>'
      text: "Rows in a card: the list without a frame of its own."
    dont:
      code: '<Card padded><List>…</List></Card>'
      text: "Inset and a frame around rows that bring their own."
related:
  - file: List
    note: "rows inside a card"
  - file: Page
    note: "the page the cards stand on"
  - file: FigureTile
    note: "a figure above a list"
---

## CardBody

Text and controls straight in a card that also holds rows: the card’s inset, the parts stacked with the kit’s gap. A card of content only uses `padded` instead.

## CardGrid

Cards side by side where there is room, stacked below that.
