---
lead: "The query a dialog is about to save, in full and read-only, so a person checks what will run before saving it."
example: query-preview
accessibility:
  - term: "Name"
    text: "A figure named by its label, so the query is announced with what it is."
  - term: "Whole query"
    text: "A query that is only its text (SQL, PromQL, Cypher, GSQL and the like) shows the text; any other query shows all its parts as JSON, so nothing is left out."
  - term: "Not translated"
    text: "The query is marked `translate=\"no\"`, so a browser translation leaves it as it is."
rules:
  - do:
      code: '<QueryPreview label="Query to save" query={query} />'
      text: "The query as it will be saved, before Save."
    dont:
      code: '<pre>{query.sql}</pre>'
      text: "Only one part of the query: the rest would be saved unseen."
related:
  - file: Dialog
    note: "where it stands"
  - file: Field
    note: "the label in the field’s look"
---
