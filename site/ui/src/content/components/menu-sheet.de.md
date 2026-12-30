---
lead: "Ein langes Menü auf dem Telefon: ein Button mit Icon, der seine Einträge als Blatt von unten öffnet, statt als Menü, das über das Fenster hinausläuft."
example: menu-sheet
accessibility:
  - term: "Rolle und Name"
    text: "Button und Blatt tragen dasselbe `label`. Darin steht ein `role=\"menu\"` mit den Menüeinträgen des Kits."
  - term: "Tastatur"
    text: "Pfeiltasten, Pos1, Ende und Anfangsbuchstaben bewegen zwischen den Einträgen. Tab geht zum Schließen-Button des Blatts und zurück."
  - term: "Schließen"
    text: "Eine Wahl, das X, Esc, Zurück oder ein Tippen daneben schließen das Blatt. Der Fokus kehrt zum Button zurück."
rules:
  - do:
      code: 'usePhone() ? <MenuSheet … /> : <ToolbarMenu … />'
      text: "Nur auf dem Telefon. Ein breites Fenster behält das Menü am Button."
    dont:
      code: '<MenuSheet label="Mehr" icon="more" entries={[rename, remove]} />'
      text: "Ein Blatt für zwei Einträge: Das ist ein `ToolbarMenu`."
related:
  - file: ToolbarMenu
    note: "ein Menü an seinem Button"
  - file: Drawer
    note: "ein Blatt mit anderem Inhalt als einem Menü"
---
