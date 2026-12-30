---
lead: "Ein Satz sagt, was hier stehen wird. Eine Aktion führt dorthin."
rule: "Ein Satz sagt, was hier stehen wird. Eine Aktion führt dorthin. Fehlt das Recht dazu, steht nur der Satz da."
components: [EmptyState, Button]
sections:
  - id: action
    title: "Ein Satz, eine Aktion"
    example: empty-state
    text: "Der Titel sagt, was fehlt, der Satz, was hier stehen wird, die Aktion den ersten Schritt."
    code: |
      <EmptyState icon="dashboards" title="Noch keine Dashboards"
        action={{ label: "Neues Dashboard", icon: "plus", onClick: create }}>
        Ein Dashboard hält Panels, die deine Daten zeigen. Beginne mit einem leeren oder importiere eins.
      </EmptyState>
  - id: no-right
    title: "Ohne das Recht"
    example: pattern-empty-no-right
    text: "Wer hier nichts anlegen darf, sieht den Satz und wer helfen kann, keinen Button, der nur ablehnen würde."
    code: |
      <EmptyState icon="dashboards" title="Noch keine Dashboards">
        Ein Dashboard hält Panels, die deine Daten zeigen. Bitte jemanden mit Bearbeitungsrecht, das erste anzulegen.
      </EmptyState>
---
