---
lead: "Was getan wurde, ein Schritt nach dem anderen: Schema gelesen, Abfrage ausgeführt, Antwort geschrieben."
since: "0.9.2"
example: step-list
accessibility:
  - term: "Vorlesen"
    text: "Jeder Schritt sagt seinen Zustand in einem Wort vor dem Titel. Das Zeichen allein würde nichts sagen."
  - term: "Ansage"
    text: "`live` sagt neue Schritte ruhig an. Lass es weg, wo die Seite sie selbst ansagt."
  - term: "Zustand"
    text: "Einzelheiten lassen sich aufklappen. Die eines fehlgeschlagenen Schritts sind von Anfang an offen."
rules:
  - do:
      code: '<Step status="done" title="Schema gelesen" meta="3 Tabellen, 0,2 s" />'
      text: "Angaben, die einmal gesetzt werden, wenn der Schritt fertig ist."
    dont:
      code: 'meta={`${seconds} s`}'
      text: "Eine laufende Uhr. In einer `live`-Liste liest jeder Takt den Schritt erneut vor."
related:
  - file: Progress
    note: "wie weit eine Sache ist"
  - file: StateStrip
    note: "Zustände über die Zeit"
  - file: FactList
    note: "Angaben ohne Reihenfolge"
---

## Step

Ein Schritt: sein `status`, seine Worte, leise Angaben dahinter und als Kinder Einzelheiten, die sich aufklappen lassen.
