---
lead: "Eine Liste als Tabelle: Zeilen gleicher Dinge, Spalten mit ihren Angaben. Auf dem Telefon wird jede Zeile zu einer kleinen Karte, wenn du das nicht abschaltest."
example: table
accessibility:
  - term: "Aufbau"
    text: "Eine echte `<table>` mit Kopfzellen (`scope=\"col\"`). Eine Spalte ohne sichtbaren Text, etwa die Aktionen, bekommt einen unsichtbaren Namen."
  - term: "Sortieren"
    text: "Ein sortierbarer Kopf ist ein Button. Die Spalte sagt mit `aria-sort`, wie sie sortiert ist, und ein Pfeil zeigt es."
  - term: "Gestapelte Zeilen"
    text: "`stack` ist von selbst an. Die Rollen der Tabelle sind ausgeschrieben. So hört ein Screenreader Zeilen, Spalten und Köpfe auch dann, wenn ein Telefon die Zeilen als Karten zeigt."
  - term: "Datenraster"
    text: "Abfrageergebnisse behalten auf dem Telefon ihre Spalten: `grid` stapelt nie. Setze es in ein `TableScroll`. Das scrollt seitwärts und ist dabei mit der Tastatur erreichbar."
  - term: "Aktionen der Zeile"
    text: "Nenne jede Aktion mit ihrer Zeile („Bearbeiten: Bestellungen“). So sagt auch eine Liste der Buttons der Seite, was jeder tut."
rules:
  - do:
      code: '<TableCell label="Status">Verbunden</TableCell>'
      text: "Gib jeder Zelle nach der ersten den Namen ihrer Spalte. So liest sich auch eine gestapelte Zeile."
    dont:
      code: '<TableCell>Verbunden</TableCell>'
      text: "Zellen ohne den Namen ihrer Spalte in einer Tabelle, die stapelt: Ein Telefon zeigt nackte Werte."
  - do:
      code: '<Table><TableHead>…</TableHead><TableBody>…</TableBody></Table>'
      text: "Die Teile des Kits: Sie bringen das Aussehen, die Rollen und das Stapeln mit."
    dont:
      code: '<table className="table">'
      text: "Ein rohes Element mit Klassen des Kits. Die Prüfung `kit.test.ts` lehnt es ab."
related:
  - file: List
    note: "Zeilen einer Sache ohne Spalten"
  - file: ListToolbar
    note: "Suche und Filter über einer Liste oder Tabelle"
  - file: Pagination
    note: "Seiten einer langen Liste"
---

## TableHead

Die Gruppe der Kopfzeilen.

## TableBody

Die Gruppe der Zeilen mit Inhalt.

## TableRow

Eine Zeile.

## TableHeader

Ein Spaltenkopf. Ohne sichtbaren Text braucht er einen unsichtbaren Namen. Mit `sort` wird er ein Button, der nach seiner Spalte sortiert.

## TableCell

Eine Zelle. In einer Tabelle, die stapelt, nennt `label` auf dem Telefon ihre Spalte.

## TableScroll

Der Kasten um eine Tabelle, die breiter ist als ihr Platz. Er scrollt seitwärts, trägt den Namen der Tabelle und ist nur dann in der Tab-Reihenfolge, wenn es etwas zu scrollen gibt.
