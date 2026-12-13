---
lead: "One sentence says what will be here. One action leads there."
rule: "One sentence says what will be here. One action leads there. Without the right to it, only the sentence stands."
components: [EmptyState, Button]
sections:
  - id: action
    title: "One sentence, one action"
    example: empty-state
    text: "The title says what is missing, the sentence what will be here, the action the first step."
    code: |
      <EmptyState icon="dashboards" title="No dashboards yet"
        action={{ label: "New dashboard", icon: "plus", onClick: create }}>
        A dashboard holds panels that show your data. Start with an empty one or import one.
      </EmptyState>
  - id: no-right
    title: "Without the right"
    example: pattern-empty-no-right
    text: "Someone who may not create anything here sees the sentence and who can help, not a button that would only refuse."
    code: |
      <EmptyState icon="dashboards" title="No dashboards yet">
        A dashboard holds panels that show your data. Ask an editor to create the first one.
      </EmptyState>
---
