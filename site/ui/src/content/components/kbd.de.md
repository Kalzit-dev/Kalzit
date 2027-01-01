---
lead: "Eine Tastenkappe für eine Taste, die im Fließtext, einem Tooltip oder einem Hinweis genannt wird. Ein ganzes Tastenkürzel mit seinen Umschalttasten ist `Keys`, das aus diesen besteht."
example: kbd
accessibility:
  - term: "Element"
    text: "Das Element `kbd`, damit die Taste als Tastatureingabe ausgezeichnet ist."
  - term: "Worte"
    text: "Der eigene Name der Taste, wie die Tastatur ihn zeigt („Esc“, „Eingabe“); der Satz darum sagt, was sie tut."
rules:
  - do:
      code: 'Drücke <Kbd>Esc</Kbd>, um das Panel zu schließen.'
      text: "Eine Taste in einem Satz, der sagt, was sie tut."
    dont:
      code: '<Kbd>Strg</Kbd>+<Kbd>K</Kbd>'
      text: "Ein Tastenkürzel von Hand zusammengesetzt: `Keys` zeigt es in der Schreibweise des Systems."
related:
  - file: IconButton
    note: "ein Button, der sein Tastenkürzel zeigt"
  - file: Hint
    note: "die Zeile, in der eine Taste oft steht"
---
