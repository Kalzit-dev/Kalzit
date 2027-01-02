---
lead: "Der runde Ausschnitt eines Bildes, der bleibt: Das Bild bewegt sich unter einem festen Kreis."
since: "0.9.2"
example: picture-crop
accessibility:
  - term: "Tastatur"
    text: "Ein Tab-Halt: Die Pfeiltasten verschieben den Ausschnitt, mit Umschalt weiter, Bild auf und Bild ab machen das Bild größer und kleiner. Sag das in einem Text und nenne ihn mit `describedBy`."
  - term: "Zeiger"
    text: "Ziehen bewegt das Bild, mit Maus, Stift oder Finger."
  - term: "Grenzen"
    text: "Er wählt nur aus: `square` steht in Bildpunkten des Bildes, zuschneiden oder senden muss der Aufrufer."
rules:
  - do:
      code: '<PictureCrop … /> <Field label="Größe"><Slider … /></Field>'
      text: "Ein Schieberegler daneben, für alle, die die Tasten nicht kennen."
    dont:
      code: 'smallest={1}'
      text: "Ein Ausschnitt aus wenigen Bildpunkten, unscharf in jeder Größe."
related:
  - file: FileButton
    note: "die Datei davor wählen"
  - file: Avatar
    note: "wo der Ausschnitt erscheint"
---

## CropPreview

Derselbe Ausschnitt in den Größen eines Avatars, neben einem `PictureCrop`. Er ist Schmuck und für
Screenreader verborgen.
