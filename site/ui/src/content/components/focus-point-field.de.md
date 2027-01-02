---
lead: "Der Punkt eines Bildes, der bei jedem Zuschnitt sichtbar bleibt, etwa beim Hintergrund der Anmeldeseite."
since: "0.9.2"
example: focus-point-field
accessibility:
  - term: "Tastatur"
    text: "Das Bild ist ein Tab-Halt: Die Pfeiltasten bewegen den Punkt um 5 Prozent. Die zwei Zahlenfelder danach nehmen jeden ganzen Prozentwert."
  - term: "Name"
    text: "`areaLabel` benennt das Bild als Bedienelement und sagt, wo der Punkt steht und wie du ihn bewegst."
  - term: "Aus"
    text: "Mit `disabled` bleibt das Bild ein Tab-Halt und wird als nicht verfügbar vorgelesen; die Zahlenfelder sind aus."
rules:
  - do:
      code: '<FocusPointField src={picture} value={point} … />'
      text: "Wo dasselbe Bild am Telefon und auf einem breiten Bildschirm anders zugeschnitten wird."
    dont:
      code: '<img onClick={…} />'
      text: "Ein Bild, das nur eine Maus bedienen kann."
related:
  - file: Slider
    note: "eine Zahl"
  - file: FileDrop
    note: "das Bild wählen"
---
