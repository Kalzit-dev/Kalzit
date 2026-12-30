---
lead: "Platzhalter in der Form von Inhalt, der noch lädt: neutrale Balken mit einem leisen Schimmer, still bei reduzierter Bewegung."
example: skeleton
accessibility:
  - term: "Beschäftigt"
    text: "Der ladende Container markiert sich mit `aria-busy`. Die Balken sind für Hilfstechnik verborgen, und ein verstecktes Wort sagt, wofür sie stehen."
  - term: "Keine Live-Region"
    text: "Ein Dashboard zeigt einen je Panel; eine Statusregion in jedem würde das Laden wieder und wieder ansagen."
  - term: "Bewegung"
    text: "Der Schimmer hält an, wenn das System reduzierte Bewegung wünscht."
rules:
  - do:
      code: '<div aria-busy={loading}>{loading ? <Skeleton variant="panel" /> : chart}</div>'
      text: "Die Form dessen, was kommt, dort, wo es kommt."
    dont:
      code: '{loading ? <Skeleton /> : null}'
      text: "Platzhalter in einem Container, der nicht sagt, dass er beschäftigt ist."
related:
  - file: Progress
    note: "wie weit eine lange Aufgabe ist"
  - file: EmptyState
    note: "geladen, aber nichts da"
---
