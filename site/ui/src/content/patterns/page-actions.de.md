---
lead: "Die Aktionen einer Seite stehen in ihrer Titelzeile oben rechts."
rule: "Aktionen der Seite stehen in der Titelzeile oben rechts. Hat ein Abschnitt eine eigene Aktion, ist er eine Card mit der Aktion im Kopf. Eine lose Zeile unter dem Titel gibt es nicht."
components: [Page, PageActions, Card]
sections:
  - id: page-and-card
    title: "Die Aktion der Seite und die eines Abschnitts"
    example: pattern-page-actions
    text: "Die Hauptaktion der Seite steht neben ihrer Überschrift. Die Verbindung hat eine eigene Aktion, deshalb ist sie eine Card mit Testen im Kopf. Die Überschrift nimmt den freien Platz, so rutschen die Aktionen nie unter eine lange Einleitung."
    code: |
      <Page title="Datenquellen" lead="Woher Kalzit Daten liest.">
        <PageActions>
          <Button variant="primary" icon="plus">Neue Datenquelle</Button>
        </PageActions>
        <Card title="Verbindung" headerEnd={<Button size="small">Testen</Button>} padded>
          …
        </Card>
      </Page>
---
