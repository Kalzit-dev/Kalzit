---
lead: "Ein erhöhter, gerahmter Kasten für eine Gruppe von Einstellungen, Zeilen oder Angaben. Mit Titel ist er ein benannter Abschnitt."
example: card
accessibility:
  - term: "Abschnitt"
    text: "Mit Titel, oder benannt mit `aria-labelledby` oder `aria-label`, ist er eine `section` und unter den Bereichen der Seite zu finden; sonst ein einfaches `div`."
  - term: "Überschriftenebene"
    text: "`titleAs` setzt die Ebene des Titels in der Seite: standardmäßig `h3`, `h2`, wo die Karten die Abschnitte der Seite sind."
  - term: "Titelzeile"
    text: "`headerEnd` hält an ihrem Ende einen Zustand oder eine Aktion; `headerSearch` eine kompakte Suche über die Zeilen der Karte, die auf dem Telefon eine eigene Zeile bekommt."
rules:
  - do:
      code: '<Card title="Anmeldung" headerEnd={<Badge tone="quiet">An</Badge>} padded>'
      text: "Eine Gruppe mit ihrem Namen und Zustand in der Titelzeile."
    dont:
      code: '<Card><Card>…</Card></Card>'
      text: "Eine Karte in einer Karte."
  - do:
      code: '<Card title="Mitglieder"><List flush>…</List></Card>'
      text: "Zeilen in einer Karte: die Liste ohne eigenen Rahmen."
    dont:
      code: '<Card padded><List>…</List></Card>'
      text: "Innenabstand und Rahmen um Zeilen, die ihre eigenen mitbringen."
related:
  - file: List
    note: "Zeilen in einer Karte"
  - file: Page
    note: "die Seite, auf der die Karten stehen"
  - file: FigureTile
    note: "eine Kennzahl über einer Liste"
---

## CardBody

Text und Bedienelemente direkt in einer Karte, die auch Zeilen hält: der Innenabstand der Karte, die Teile mit dem Abstand des Kits gestapelt. Eine Karte nur mit Inhalt nimmt stattdessen `padded`.

## CardGrid

Karten nebeneinander, wo Platz ist, darunter gestapelt.
