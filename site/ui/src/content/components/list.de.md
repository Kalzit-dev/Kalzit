---
lead: "Einträge als Zeilen, bündig untereinander, durch eine Linie getrennt: ein Name, eine leisere Zeile, eine Angabe und die Aktionen am Ende."
example: list
accessibility:
  - term: "Rolle und Name"
    text: "Eine `ul` aus `li`-Zeilen. Benannt durch `label`, wo keine Überschrift direkt davor sie benennt."
  - term: "Tastatur"
    text: "Mit `useRowKeys` ist eine Zeile in der Tab-Reihenfolge, Pfeil nach oben und nach unten bewegen zwischen den Zeilen, Pos1 und Ende springen. Die Bedienelemente in einer Zeile bleiben mit Tab erreichbar."
  - term: "Aktionen der ganzen Zeile"
    text: "Eine Zeile, die als Ganzes ein Link oder Button ist, ist `interactive` und bekommt die Tönung beim Darüberfahren; eine Zeile, deren eigene Buttons die Arbeit tun, nicht."
  - term: "Gefunden"
    text: "Eine Zeile, die über eine Suche oder einen Link erreicht wurde, bekommt kurz eine leise Tönung, nie einen Rahmen."
rules:
  - do:
      code: '<Row title="Bestellungen" meta="PostgreSQL" actions={<Button>Bearbeiten</Button>} />'
      text: "Zuerst der Name, leisere Angaben danach, Aktionen am Ende."
    dont:
      code: '<Row title={<b style={{ color: "red" }}>Bestellungen</b>} />'
      text: "Eine Zeile mit eigenem Aussehen: Die Liste liest sich dann ungleich."
  - do:
      code: '<Card title="Mitglieder"><List flush>…</List></Card>'
      text: "In einer Karte `flush`: Die Karte zeichnet den Rahmen."
    dont:
      code: '<Card title="Mitglieder"><List>…</List></Card>'
      text: "Ein Rahmen im Rahmen."
related:
  - file: ListToolbar
    note: "Suchen, Filtern und Sortieren darüber"
  - file: Table
    note: "Einträge mit vielen Spalten zum Vergleichen"
  - file: Pagination
    note: "Seite für Seite durch lange Listen"
  - file: ContextMenu
    note: "das Menü einer Zeile"
---

## Row

Eine Zeile einer `List`: ein Icon oder Bild vor dem Titel, der Titel und eine leisere Zeile darunter, eine Angabe in einer eigenen Spalte und die Aktionen am Ende. `density="comfortable"` für Einstellungs- und Kontozeilen mit Beschreibung.
