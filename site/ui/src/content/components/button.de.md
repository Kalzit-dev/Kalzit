---
lead: "Eine Aktion in Worten. Nimm primary einmal je Ansicht, für alles andere secondary oder eine leisere Variante."
example: button
variants: button-variants
variantNotes:
  - name: bar
    since: "0.8.8"
    text: "Ein Balken in einem Diagramm. Er füllt die Höhe seiner Zeile und hat kein eigenes Aussehen."
accessibility:
  - term: "Rolle und Name"
    text: "Ein `<button type=\"button\">`. Sein Text ist sein Name. Für eine Aktion nur mit Icon nimm `IconButton` mit `label`."
  - term: "Tastatur"
    text: "Eingabe und Leertaste lösen aus. Ein Formular sendet nur `type=\"submit\"` ab."
  - term: "Lädt"
    text: "`aria-busy` und `aria-disabled`. Der Button behält den Fokus und bleibt in der Tab-Reihenfolge. Ein zweiter Klick tut nichts."
  - term: "Fokus"
    text: "Ein neutraler Ring, nur bei `:focus-visible`: 2 px breit, 2 px Abstand."
  - term: "Erzwungene Farben"
    text: "Der Button nimmt die Farben des Systems an. Die Bedeutung trägt immer das Wort, nie die Füllung allein."
rules:
  - do:
      example: button-do
      text: "Eine Hauptaktion je Ansicht. Ihr Wort sagt, was geschieht."
    dont:
      example: button-dont
      text: "Mehrere primary nebeneinander. Oder ein Wort wie „OK“, das nichts sagt."
  - do:
      code: '<Button variant="ghost" className="row__end">'
      text: "`className` setzt nur den Platz."
    dont:
      code: '<button className="button button--primary">'
      text: "Ein rohes Element mit Klassen des Kits. Die Prüfung `kit.test.ts` lehnt es ab."
related:
  - file: IconButton
    note: "eine Aktion als Icon"
  - file: ToolbarMenu
    note: "mehrere Aktionen hinter einem Button"
  - label: "Muster: Formulare, Dialoge"
---

## LinkButton

Ein Link, der wie ein Button aussieht: Er führt woandershin, etwa zu einem Download oder einer anderen Seite, statt etwas zu tun. Links innerhalb der App nehmen den `<Link>` des Routers mit `buttonClass`.
