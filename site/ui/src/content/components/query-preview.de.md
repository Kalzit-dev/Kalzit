---
lead: "Die Abfrage, die ein Dialog gleich speichert, vollständig und nur lesbar, damit man vor dem Speichern prüft, was laufen wird."
example: query-preview
accessibility:
  - term: "Name"
    text: "Eine Figur, benannt durch ihr Label, damit die Abfrage mit dem angesagt wird, was sie ist."
  - term: "Ganze Abfrage"
    text: "Eine Abfrage, die nur ihr Text ist (SQL, PromQL, Cypher, GSQL und ähnliche), zeigt den Text; jede andere zeigt alle ihre Teile als JSON, damit nichts fehlt."
  - term: "Nicht übersetzt"
    text: "Die Abfrage trägt `translate=\"no\"`, damit eine Übersetzung im Browser sie lässt, wie sie ist."
rules:
  - do:
      code: '<QueryPreview label="Zu speichernde Abfrage" query={query} />'
      text: "Die Abfrage, wie sie gespeichert wird, vor dem Speichern."
    dont:
      code: '<pre>{query.sql}</pre>'
      text: "Nur ein Teil der Abfrage: Der Rest würde ungesehen gespeichert."
related:
  - file: Dialog
    note: "wo sie steht"
  - file: Field
    note: "das Label im Aussehen des Felds"
---
