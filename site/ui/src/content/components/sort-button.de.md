---
lead: "Der Name einer Spalte, der nach ihr sortiert. Die Tabelle des Kits bringt ihn schon mit; nimm ihn allein nur im Kopf einer Tabelle, die nicht das Kit zeichnet."
since: "0.9.2"
example: sort-button
accessibility:
  - term: "Name"
    text: "Der Name der Spalte. Das Zeichen daneben wird nicht vorgelesen."
  - term: "Zustand"
    text: "Die Kopfzelle um ihn herum sagt mit `aria-sort`, wie die Spalte sortiert ist."
  - term: "Lange Texte"
    text: "Mit `look=\"fill\"` wird ein langer Name gekürzt, sein Zeichen bleibt sichtbar und der ganze Name steht im Tooltip."
rules:
  - do:
      code: '<th aria-sort={sort}><SortButton sort={sort} onClick={sortNext}>Dauer</SortButton></th>'
      text: "Der Zustand steht auch an der Zelle."
    dont:
      code: '<TableHeader><SortButton sort="none">Name</SortButton></TableHeader>'
      text: "In der eigenen Tabelle des Kits. Das macht `TableHeader` mit `sort`."
related:
  - file: Table
    note: "die Tabelle des Kits, deren Kopf von selbst sortiert"
  - file: LegendKey
    note: "ein Eintrag in der Legende eines Diagramms"
---
