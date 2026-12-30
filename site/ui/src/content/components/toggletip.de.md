---
lead: "Ein kleiner Info-Button mit einem Text von wenigen Zeilen über etwas daneben: die Beschreibung eines Panels, was eine Einstellung tut."
example: toggletip
accessibility:
  - term: "Name und Beschreibung"
    text: "Der Button ist durch `label` benannt; Screenreader bekommen den Text jederzeit als seine Beschreibung, aus einer versteckten Kopie. Der schwebende Kasten ist nur für die Augen."
  - term: "Erscheinen"
    text: "Beim Darüberfahren und beim Fokus mit der Tastatur; ein Drücken (auf dem Telefon ein Tippen) hält ihn offen bis zum nächsten Drücken, bis Esc oder bis der Fokus geht (WCAG 1.4.13)."
  - term: "Ebene"
    text: "Er liegt über der ganzen Seite, damit eine Karte oder ein Panel, das abschneidet, ihn nicht kappt."
rules:
  - do:
      code: '<Toggletip label="Über Umsatz je Region">Bestellungen der letzten …</Toggletip>'
      text: "Ein Label, das sagt, worum es im Text geht."
    dont:
      code: '<Toggletip label="Info">…</Toggletip>'
      text: "Mehrere Buttons „Info“ auf einer Seite, die alle gleich klingen."
  - do:
      code: '<Toggletip …>Wenige Zeilen Text.</Toggletip>'
      text: "Nur Text."
    dont:
      code: '<Toggletip …><Button>Öffnen</Button></Toggletip>'
      text: "Bedienelemente darin: Sie sind nicht erreichbar. Das ist ein `Popover`."
related:
  - file: IconButton
    note: "WithTooltip benennt ein Bedienelement"
  - file: Popover
    note: "Bedienelemente in einem kleinen Kasten"
  - file: Hint
    note: "Text, der sichtbar bleibt"
---
