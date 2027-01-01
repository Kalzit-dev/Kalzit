---
lead: "Ein Label, sein Bedienelement, ein Hinweis und ein Fehler, miteinander verbunden. Setze ein Bedienelement hinein; das Feld benennt und beschreibt es."
example: field
variantNotes:
  - name: FieldLabel
    since: "0.9.2"
    text: "Der Name einer Gruppe mit eigener Anordnung, siehe unten."
  - name: FieldPart
    since: "0.9.2"
    text: "Ein zweites Bedienelement in einem Feld, siehe unten."
accessibility:
  - term: "Name"
    text: "Das Label benennt das Bedienelement darin. Das Element liest das Feld über `useFieldControl`, deshalb muss keine `id` von Hand weitergegeben werden."
  - term: "Beschreibung"
    text: "Hinweis und Fehler sind mit `aria-describedby` verbunden. So liest ein Screenreader sie vor, wenn das Element den Fokus bekommt."
  - term: "Fehler"
    text: "Der Fehler setzt `aria-invalid` am Bedienelement und wird mit ihm vorgelesen. Er zeigt ein Icon und Worte, nie nur eine rote Linie."
  - term: "Pflicht"
    text: "`required` setzt `aria-required` am Bedienelement, damit es mit ihm angesagt wird."
rules:
  - do:
      code: '<Field label="Port" error="Gib eine Zahl von 1 bis 65535 ein."><Input … /></Field>'
      text: "Ein Fehler, der sagt, was zu tun ist, an dem Feld, zu dem er gehört."
    dont:
      code: '<FormAlert>Der Port ist falsch.</FormAlert>'
      text: "Das Problem eines Felds nur oben im Formular."
  - do:
      code: '<Field label="Name" hint="Erscheint in Listen."><Input … /></Field>'
      text: "Ein Hinweis, der sagt, wofür der Wert gebraucht wird."
    dont:
      code: '<Input placeholder="Name" />'
      text: "Ein Platzhalter statt eines Labels. Er verschwindet beim Tippen."
related:
  - file: TextField
    note: "Feld und Eingabe in einem"
  - file: Select
    note: "eine Wahl aus einer Liste in einem Feld"
  - file: FormAlert
    note: "das Problem des ganzen Formulars"
---

## FieldHint

Eine Hinweiszeile im Aussehen des Felds, für ein Bedienelement, das das Feld nicht umschließen kann, etwa eine Reihe von Bedienelementen oder einen Code-Editor. Gib dem Element `aria-describedby` mit ihrer `id`.

## FieldError

Eine Fehlerzeile im Aussehen des Felds, mit Icon und Worten. Sie wird sofort angesagt, außer `announce` ist aus, für einen Fehler, der von Anfang an steht. Gib dem Element `aria-describedby` mit ihrer `id`.

## FieldGroup

Ein Feld aus mehreren Bedienelementen, etwa eine Liste von Checkboxen oder eine Zeit mit ihrer Einheit. Ein Fieldset ohne Rahmen: Seine Legende benennt die Gruppe, Hinweis und Fehler beschreiben die Gruppe. Jedes Element darin behält seinen eigenen Namen.

## Input

Eine Texteingabe im Aussehen des Kits. In einem `Field` wird sie von ihm benannt und beschrieben. `mono` für Code, Schlüssel und Adressen.

## Textarea

Eine Texteingabe über mehrere Zeilen im Aussehen des Kits.

## NativeSelect

Die eigene Auswahl des Browsers im Aussehen des Kits, für kurze feste Listen wie eine Seitengröße. Längere oder durchsuchbare Listen nehmen `Select`.

## FieldLabel

Der Name einer Gruppe mit eigener Anordnung, im Aussehen eines Feldlabels: eine `legend` in einem Fieldset oder ein `span` für `aria-labelledby`.

## FieldPart

Ein zweites Bedienelement in einem `Field`, etwa „Weitere hinzufügen“ unter einer Auswahl. Es hat eine eigene id und einen eigenen Namen, das Label des Felds bleibt also beim ersten.
