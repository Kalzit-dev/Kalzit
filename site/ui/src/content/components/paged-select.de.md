---
lead: "Ein Wert aus einer Liste, die der Server seitenweise ausgibt, etwa Personen oder Teams."
since: "0.9.2"
example: paged-select
accessibility:
  - term: "Fokus"
    text: "Er geht zur Auswahl, wenn „Mehr anzeigen“ oder „Erneut versuchen“ verschwindet."
  - term: "Ansage"
    text: "Nach jeder Seite wird die Zahl der geladenen Einträge angesagt."
  - term: "Werte"
    text: "Gib `valueLabel` für einen Wert, der auf einer späteren Seite stehen kann. Sonst sagt das Element, dass er noch nicht geladen ist."
rules:
  - do:
      code: '<PagedSelect valueLabel={owner.name} hasMore onMore={loadMore} … />'
      text: "Der gewählte Name ist sofort zu sehen."
    dont:
      code: '<Select … /> <Button>Mehr anzeigen</Button>'
      text: "Eine Auswahl und ein Button, die nichts voneinander wissen."
related:
  - file: Select
    note: "eine Liste, die ganz da ist"
  - file: MultiSelect
    note: "mehrere Werte"
  - file: Pagination
    note: "Seiten einer Liste auf der Seite"
---
