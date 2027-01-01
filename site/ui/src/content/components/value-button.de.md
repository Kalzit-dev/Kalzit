---
lead: "Ein Wert oder Name, der ein Button ist und sich wie Text liest: eine Zelle einer Tabelle, ein Feld eines Dokuments, der Name eines Knotens."
since: "0.9.2"
example: value-button
accessibility:
  - term: "Rolle und Name"
    text: "Ein Button, benannt durch den Wert, den er zeigt."
  - term: "Zustand"
    text: "`pressed` für einen von mehreren, die sich auswählen lassen (`aria-pressed`), `current` für den, der gerade gezeigt wird (`aria-current`)."
  - term: "Zeiger"
    text: "`target=\"line\"` macht ihn so hoch wie ein Zeigerziel; `target=\"pad\"` legt einen durchsichtigen Rand darum, der nichts verschiebt, für eine Tabellenzeile."
  - term: "Aussehen"
    text: "Ein Name wird unter dem Zeiger unterstrichen. Ein Wert, der etwas setzt, hat immer eine gepunktete Linie und hebt sich so von den Werten daneben ab."
rules:
  - do:
      code: '<ValueButton look="value" target="pad" onClick={setRegion}>eu-central</ValueButton>'
      text: "Ein Wert in einer Tabelle, der eine Variable setzt."
    dont:
      code: '<ValueButton onClick={save}>Speichern</ValueButton>'
      text: "Eine Aktion in Worten. Sie braucht das Aussehen eines Buttons."
related:
  - file: Button
    note: "eine Aktion in Worten; in einem Satz ihre Variante `link`"
  - file: Tag
    note: "ein Wert, der filtert oder sich entfernen lässt"
  - file: RowButton
    note: "die ganze Zeile ist der Button"
---
