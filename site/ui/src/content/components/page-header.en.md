---
lead: "The head of a page: its title, one sentence, one main action and the rest in a menu. `Page` brings it already."
since: "0.9.2"
example: page-header
accessibility:
  - term: "Heading"
    text: "The title is the page’s only `h1`. With `titleHidden` it is only read out, where the top bar shows the name."
  - term: "Menu"
    text: "The rest stands behind “…”, before the main action, with a name of its own."
rules:
  - do:
      code: 'action={<Button variant="primary">Invite</Button>}'
      text: "The one thing people come for."
    dont:
      code: 'action={<><Button>Export</Button><Button>Copy</Button><Button>Invite</Button></>}'
      text: "Three actions side by side. Two belong into `menu`."
related:
  - file: Page
    note: "the whole page, with this head"
  - file: Card
    note: "a section with its own action"
  - file: BackLink
    note: "the way back over the title"
---
