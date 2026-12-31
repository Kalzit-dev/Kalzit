---
lead: "Der Kopf eines Dialogs, der als Ganzes durchsucht wird: der Titel mit Schließen, darunter die Suche. Er bleibt stehen, während die Liste scrollt."
since: "0.9.2"
example: dialog-search-head
accessibility:
  - term: "Name"
    text: "`titleId` geht an das `aria-labelledby` des Dialogs, damit der Titel ihn benennt."
  - term: "Ansage"
    text: "`count` ist nur für das Auge. Sage die Zahl der Treffer in einer eigenen Statuszeile an."
  - term: "Tastatur"
    text: "Behandle die Pfeiltasten in `onKeyDown` am Feld, um durch die Treffer zu gehen."
rules:
  - do:
      code: '<DialogSearchField label="Visualisierung suchen" … />'
      text: "Der Dialog ist dafür da, eine Sache zu finden."
    dont:
      code: '<DialogSearchHead title="Umbenennen">…</DialogSearchHead>'
      text: "Ein Dialog ohne Suche. Das ist ein `Dialog`."
related:
  - file: Dialog
    note: "ein Dialog ohne Suche"
  - file: Combobox
    note: "eine Suche mit ihrer Trefferliste"
---

## DialogSearchField

Das Feld im Kopf: eine Lupe, die Eingabe und eine leise Anzahl am Ende.
