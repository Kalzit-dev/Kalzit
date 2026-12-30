---
lead: "Eine Aktion als Kachel, Icon über Name, zwischen anderen ihrer Art: die Visualisierungen, mit denen ein neues Panel beginnen kann."
since: "0.9.2"
example: action-tile
accessibility:
  - term: "Rolle und Name"
    text: "Ein Button, benannt durch `label`. Das Icon ist Schmuck."
  - term: "Tastatur"
    text: "Jede Kachel ist ein Tab-Halt; Eingabe und Leertaste lösen sie aus."
  - term: "Lange Texte"
    text: "Ein langer Name wird in einer schmalen Kachel gekürzt und steht ganz in ihrem Tooltip."
rules:
  - do:
      code: '<ActionTile icon="table" label="Tabelle" onClick={addTable} />'
      text: "Eine Kachel, die sofort etwas tut."
    dont:
      code: '<ActionTile icon="table" label="Tabelle" aria-pressed />'
      text: "Eine Auswahl, die gewählt bleibt. Das ist eine `PictureTile` oder eine `ChoiceCard`."
related:
  - file: ChoiceCard
    note: "eine von wenigen, die gewählt bleibt"
  - file: Button
    note: "eine einzelne Aktion"
  - file: RowButton
    note: "viele Aktionen untereinander"
---
