---
lead: "Die zwei Hälften eines Menübuttons, dessen Aussehen von seiner Stelle kommt, etwa eine Karte des Arbeitsbereichs oder eine Kontozeile: die Box und der Button darin."
since: "0.9.2"
example: menu-anchor
accessibility:
  - term: "Tastatur"
    text: "Ein Klick öffnet und schließt. Pfeil nach unten öffnet beim ersten Eintrag, Pfeil nach oben beim letzten. Escape schließt, und der Fokus kehrt zum Button zurück."
  - term: "Zustand"
    text: "Der Button sagt, ob sein Menü offen ist (`aria-expanded`) und dass er eines öffnet (`aria-haspopup`)."
  - term: "Zeiger"
    text: "Ein Druck außerhalb der Box schließt das Menü."
rules:
  - do:
      code: '<MenuTrigger menu={menu} className="workspace-card">…</MenuTrigger>'
      text: "Ein Button mit einem Aussehen, das das Kit nicht hat."
    dont:
      code: '<MenuTrigger menu={menu}><Icon name="more" /></MenuTrigger>'
      text: "Der übliche Mehr-Button. Das ist ein `ToolbarMenu`."
related:
  - file: ToolbarMenu
    note: "ein Button im Aussehen des Kits mit seinem Menü in einem"
  - file: Menu
    note: "das Menü und seine Einträge"
  - file: DialogTrigger
    note: "dasselbe für einen Button, der einen Dialog öffnet"
---

## MenuTrigger

Der Button. Er nimmt als `menu`, was `useMenuButton()` zurückgibt; die Stelle gibt ihm sein Aussehen und seine Größe auf Touch.
