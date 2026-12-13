---
lead: "The actions of a page stand in its title line, top right."
rule: "Page actions stand in the title line, top right. A section with its own action is a Card with the action in its header. There is no loose row under the title."
components: [Page, PageActions, Card]
sections:
  - id: page-and-card
    title: "The page’s action and a section’s action"
    example: pattern-page-actions
    text: "The page’s main action sits next to its heading. The connection has its own action, so it is a Card with Test in its header. The heading takes the free space, so the actions never wrap under a long lead."
    code: |
      <Page title="Data sources" lead="Where Kalzit reads data from.">
        <PageActions>
          <Button variant="primary" icon="plus">New data source</Button>
        </PageActions>
        <Card title="Connection" headerEnd={<Button size="small">Test</Button>} padded>
          …
        </Card>
      </Page>
---
