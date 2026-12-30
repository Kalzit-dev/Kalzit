<!-- source: sha256:b92b90773e7854673e75b19ab02b823318a0d9a3cdfe4481cccb87fc85514069 -->
# Das Kit von Kalzit

Jeder Bildschirm von Kalzit ist aus den Komponenten in diesem Ordner gebaut. In M9 wird daraus das
Paket `@kalzit/ui` (Board KitCss087, D11); bis dahin bleibt es `ui/src/components`. Eine fremde
Komponentenbibliothek gibt es nicht, und es kommt keine dazu. Die Kit-Galerie (`ui/src/kitGallery`,
ein Build mit `KALZIT_KIT_GALLERY=1` oder der Entwicklungsserver) zeigt jede Komponente in jedem
Zustand; diese Seite sagt, wann du welche nimmst.

## Regeln für jeden Bildschirm

- **Nur Komponenten des Kits.** Kein rohes `<button>`, `<input>`, `<textarea>`, `<select>`, kein
  eigenes `role="dialog"`, `"menu"`, `"listbox"` oder `"tooltip"` und keine von Hand geschriebenen
  Klassen des Kits (`className="button button--primary"`). Die Prüfungen in `kit.test.ts` (Klassen
  des Kits je Datei) und die Basis der rohen Elemente werden nur kleiner; am Ende der Umstellung
  (Schritt G) stehen sie bei null.
- **Aussehen über Props, Platz über `className`** (D4). Das Aussehen einer Komponente kommt aus
  ihren Props und Varianten. `className` an einer Komponente des Kits setzt nur ihren Platz:
  Abstand, Raster, Flex, Reihenfolge, Ausrichtung, Breiten. Ein Stylesheet eines Bereichs gestaltet
  nie eine Klasse des Kits oder einen inneren Teil um; die Kaskaden-Prüfung
  (`styles/cascade.test.ts`) verhindert es. Fehlt ein Aussehen, bekommt das Kit eine Variante.
- **Nur Tokens.** Farben, Abstände, Größen, Radien, Schriftgrößen, Gewichte und Dauern kommen aus
  `styles/tokens.css`. Eine neue Größe bekommt ein Token mit einem Kommentar, wo sie verwendet wird.
- **Kein Akzent-Rahmen für Zustand.** Gewählt, aktiv, aktuell und ausgewählt zeigen eine ruhige,
  neutrale Fläche (`--bg-active`) und mehr Schriftgewicht. Nie ein Rahmen, eine Kontur, ein Balken
  links, ein Leuchten oder ein Verlaufsrahmen in der Akzentfarbe, und nie ein farbiger Balken
  links, auch nicht an Knoten eines Graphen. `styles.test.ts` schlägt bei einem neuen fehl.
- **Fokus nur bei `:focus-visible`**, neutral, aus `base.css`. Eine Komponente, die ihre Teile
  abschneidet, zeichnet den Ring nach innen (`outline-offset` negativ); eine eigene Farbe bekommt
  er nie.
- **Jeder Text über i18n**, auf Deutsch mit „du“ und auf Englisch. Die eigenen Wörter des Kits
  („Schließen“, „Abbrechen“) kommen aus `common.*`; ein Bildschirm gibt seine Wörter als Props
  hinein.
- **Aktionen im Seitenkopf.** Aktionen der Seite bleiben in der Titelzeile der Seite, oben rechts
  (`Page`, `PageActions`). Ein Abschnitt mit eigener Aktion ist eine `Card` mit dieser Aktion im
  Kopf, nie eine lose Zeile über die ganze Breite unter dem Titel. Die Überschrift nimmt den freien
  Platz (`flex: 1`), so rutschen Aktionen nie unter eine lange Einleitung. Ein Dialog hat ein
  Schließen, das X in seiner Titelzeile; sein Fuß enthält nur echte Aktionen.
- **Darstellungen und erzwungene Farben.** Jede Komponente funktioniert in allen sechs
  Darstellungen (hell und dunkel, ihre Varianten, hoher Kontrast) und unter
  `forced-colors: active`: Ein Zustand, den dort eine Fläche zeigt, bekommt
  `Highlight`/`HighlightText` oder einen Rahmen in `CanvasText`.

## Welche Komponente

### Aktionen

| Bedarf                                       | Nimm                                                                                                                                                                       | Nicht                                              |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Eine Aktion in Worten                        | `Button` (`primary` einmal je Ansicht, `secondary`, `ghost`, `danger`, `ghost-danger`, `link`; `size="small"` in Zeilen und Werkzeugleisten; `loading`, solange sie läuft) | ein gestaltetes `<button>` oder `<a>`              |
| Ein Link, der wie ein Button aussieht        | `LinkButton`                                                                                                                                                               | `buttonClass()` an einem `<a>` in einem Bildschirm |
| Eine Aktion als Icon                         | `IconButton` (sein `label` ist Name und Tooltip; `shortcut` zeigt die Tasten)                                                                                              | ein Icon in einem rohen Button                     |
| Einige Aktionen hinter einem Button          | `ToolbarMenu` (`appearance="button"` mit Worten, sonst ein Icon)                                                                                                           | eine eigene Liste mit `role="menu"`                |
| Aktionen per Rechtsklick oder langem Drücken | `ContextMenu` mit `useContextMenu` / `useRowContextMenu`                                                                                                                   | ein eigenes `onContextMenu`                        |
| Die Einträge eines Menüs                     | `MenuEntry` (`action`, `radio`, `checkbox`, `link`, `separator`) über `MenuEntries`                                                                                        | von Hand gebaute `menu__item`-Zeilen               |

### Auswahl und Eingabe

| Bedarf                                                                                  | Nimm                                                                                               | Nicht                                                          |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Ein beschriftetes Feld mit Hilfe und Fehler                                             | `Field` um `Input`, `Textarea`, `NativeSelect` oder `Select`; `TextField` für den einfachen Fall   | ein rohes `<input>` mit eigener Beschriftung                   |
| Ein Feld aus mehreren Bedienelementen (Zeilen mit Beschriftung, eine Liste zur Auswahl) | `FieldGroup` (Legende, Hinweis und Fehler für die Gruppe)                                          | ein eigenes Fieldset mit von Hand geschriebenem `field__label` |
| Eine Hinweis- oder Fehlerzeile für ein Bedienelement, das kein Feld umschließen kann    | `FieldHint`, `FieldError`                                                                          | `<p className="field__error">` von Hand                        |
| Eine Auswahl aus einer Liste                                                            | `Select` (durchsuchbar, Popup des Kits) oder `NativeSelect` (lange, schlichte Listen)              | `<select>`                                                     |
| An oder aus, gilt sofort                                                                | `Switch`                                                                                           | eine Checkbox, die wie ein Schalter aussieht                   |
| An oder aus in einem Formular, oder mehrere aus einer Liste                             | `Checkbox`                                                                                         | eine rohe Checkbox                                             |
| Einer von zwei bis fünf Werten, gilt sofort                                             | `SegmentedControl` (`size="small"` in Werkzeugleisten; `name` an einem Teil, der nur ein Icon ist) | Buttons mit `aria-pressed` in einer eigenen Gruppe             |
| Ein Wert, der unter mehreren gewählt werden kann (ein Filter, ein Vorschlag)            | `Tag` mit `selected` und `onToggle`                                                                | eine eigene Chip-Klasse                                        |
| Ein Wert, der entfernt werden kann (ein Label, ein Filter)                              | `Tag` mit `onRemove` und `removeLabel`                                                             | ein Chip mit eigenem Schließen-Button                          |

### Zustand und Fakten zeigen

| Bedarf                                        | Nimm                                                                                                                 | Nicht                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Ein kurzes Wort oder eine Zahl                | `Badge` (`neutral`, `quiet`, `outlined`; `danger` und `warning` nur für einen Problemzustand, immer mit seinem Wort) | eine eigene `*-badge`-Klasse            |
| Ein Wert, der zu etwas gehört (`region = eu`) | `Tag` (`mono` für Code und Labels)                                                                                   | ein eigener Chip                        |
| Eine Meldung in der Seite                     | `Notice` (`info`, `warning`, `danger`)                                                                               | ein farbiger Kasten                     |
| Ein Fehler, der zu keinem Feld gehört         | `FormAlert`                                                                                                          | ein roter Absatz                        |
| Ein ruhiger Hinweis unter einem Bedienelement | `Hint`                                                                                                               | gedämpfter Text in einer eigenen Klasse |
| Eine Zahl einer Übersicht                     | `FigureTile` in `FigureTiles`                                                                                        | eine eigene Kachel                      |
| Fortschritt                                   | `Progress`                                                                                                           | ein eigener Balken                      |
| Laden                                         | `Skeleton`                                                                                                           | ein eigener Spinner                     |
| Hier ist noch nichts                          | `EmptyState` mit seiner einen Aktion                                                                                 | ein einzelner Satz                      |
| Tasten                                        | `Kbd`                                                                                                                | `<kbd>` mit einer eigenen Klasse        |
| Eine Person                                   | `Avatar`                                                                                                             | Initialen in einem eigenen Kreis        |

### Aufbau

| Bedarf                             | Nimm                                                                                                                                    | Nicht                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Eine Seite mit Titel und Aktionen  | `Page`, `PageActions`, `Breadcrumbs`                                                                                                    | eine eigene Kopfzeile                                        |
| Ein Abschnitt mit eigener Aktion   | `Card` (Kopf mit der Aktion), `CardGrid`                                                                                                | eine lose Zeile unter dem Titel                              |
| Eine Liste von Dingen              | `List` und `Row`, mit `ListToolbar`, `ListSearch`, `Pagination`; auf dem Telefon die Filter in einem `FilterSheet`                                                                         | `<ul>` mit eigenen Zeilen                                    |
| Zeilen und Spalten                 | `Table` und ihre Teile (sortierbar, kompakt, auf Telefonen gestapelt)                                                                   | `<table>` mit eigenen Klassen                                |
| Ansichten einer Sache              | `Tabs` und `TabPanel` (`count` für eine Zahl, `disabled` für einen Reiter, der gerade nicht verfügbar ist, `size="small"` in Bereichen) | ein eigenes `role="tablist"`                                 |
| Seiten eines Bereichs als Reiter   | `TabLinks` (Links mit eigener Adresse, die aktuelle Seite markiert)                                                                     | ein `<nav>` aus Links mit von Hand geschriebenem `tabs__tab` |
| Mehr, das weggeklappt ist          | `Disclosure`                                                                                                                            | `<details>` oder ein selbst gebautes `aria-expanded`         |
| Zwei Teile mit veränderbarer Größe | `Splitter`                                                                                                                              | ein eigener Griff zum Ziehen                                 |
| Text, der lang sein kann           | `CutText`                                                                                                                               | `text-overflow` in einer eigenen Klasse                      |

### Ebenen

| Bedarf                                                     | Nimm                                                                                              | Nicht                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Eine Frage vor etwas, das sich nicht zurücknehmen lässt    | `ConfirmDialog` (der Fokus beginnt auf Abbrechen; `alert` für Endgültiges)                        | ein `Dialog` mit eigenen Buttons                    |
| Ein Formular in einem Dialog                               | `FormDialog` (Felder, Abbrechen, ein Absenden mit dem Wort der Aktion; `busy`, `error`, `danger`) | ein `Dialog` mit von Hand gebautem Formular und Fuß |
| Ein eigener Dialog (ein Arbeitsbereich, Schritte)          | `Dialog` (`size`, `footer`, `onSubmit`, `initialFocus`)                                           | `role="dialog"` an einem `div`                      |
| Details neben der Seite (ein Seitenblatt)                  | `Drawer` (`edge="bottom"`: ein Blatt von unten, für ein Ergebnis auf dem Telefon)                | ein eigenes festes Panel                            |
| Fakten oder einige Bedienelemente neben einem Button       | `Popover` (`align`, `size="wide"`, `hideTitle`, wo der Button ihn schon nennt)                    | ein eigenes Popup                                   |
| Der Name eines Bedienelements bei Darüberfahren und Fokus  | der Tooltip von `IconButton` oder `WithTooltip` um ein Bedienelement                              | `title` allein                                      |
| Ein Text von einigen Zeilen über etwas (eine Beschreibung) | `Toggletip`                                                                                       | ein eigenes `role="tooltip"`                        |
| Eine Nachricht, dass etwas geschehen ist                   | `showToast` / `showErrorToast` (`lib/toasts`)                                                     | ein eigenes Banner                                  |

`FloatingTooltip` ist die Platzierung für Tooltips und die Werteanzeige von Diagrammen;
Bildschirme nutzen sie nicht direkt, außer für Überlagerungen von Diagrammen (der Tooltip der
Zeitreihe).

## Tastatur und Screenreader

Jede Komponente bringt ihre Tastaturbedienung mit; ein Bildschirm fügt keine eigene hinzu.

- **Dialoge, Seitenblätter**: Beim Öffnen geht der Fokus hinein (zum ersten Feld oder zu
  `data-autofocus`), Tab bleibt darin, Esc schließt nur die oberste Ebene, der Fokus kehrt zum
  Auslöser zurück. Esc und Zurück behalten Getipptes in einem Dialog und sagen es; Abbrechen
  verwirft es.
- **Popover**: ein nicht modaler Dialog; der Fokus geht zu seiner Überschrift; Esc bringt den Fokus
  zurück zum Button, ein Klick daneben oder Tab hinaus schließt ihn.
- **Menüs** (`ToolbarMenu`, `ContextMenu`): Pfeiltasten, Pos1 und Ende bewegen, Tippen springt, Esc
  und Tab schließen, nach einer Wahl kehrt der Fokus zum Button zurück.
- **Tabs**: ein Tab-Halt (wandernder Tabindex); Pfeiltasten, Pos1 und Ende bewegen und wählen und
  überspringen deaktivierte Reiter.
- **SegmentedControl**: eine `radiogroup` mit einem Tab-Halt; Pfeiltasten bewegen und wählen.
  Ein Teil mit einem `name` zeigt ihn als Tooltip des Kits, wenn der Zeiger oder der Tastaturfokus
  darauf steht.
- **Tag**: Ein wählbares Tag ist ein Umschalt-Button (`aria-pressed`); ein entfernbares Tag hat
  einen benannten Button zum Entfernen.
- **Toggletip**: Der Text ist jederzeit die Beschreibung des Buttons; er erscheint bei
  Darüberfahren und Fokus, bleibt nach einem Druck offen und schließt beim nächsten Druck, mit Esc
  oder wenn der Fokus geht.

## Eine Komponente hinzufügen

1. Sieh zuerst auf dieser Seite und in der Galerie nach: Meist ist der Bedarf eine Variante einer
   vorhandenen Komponente. Eine neue Variante ist besser als eine neue Komponente.
2. Nimm das Aussehen vom neuesten freigegebenen Board in `docs/design/blueprint/`, das sie zeichnet.
   Ein neues Aussehen braucht zuerst ein Board.
3. Schreib `Name.tsx` und `name.css` hier. Das Stylesheet legt seine Regeln in `@layer kit.parts`
   (oder `kit.composed` für eine Komponente aus anderen), nutzt nur Tokens und hat einen Block für
   `forced-colors`, wenn eine Fläche Bedeutung trägt. Die Komponente importiert nur aus dem Kit, aus
   `i18n`, `lib` und `shortcuts` (D11).
4. Melde sie an: das Stylesheet in `KIT_SHEETS` (`kit.test.ts`), das Modul in `KIT_MODULES`
   (`kitScan.ts`), wenn es Klassen des Kits schreibt, und ihre Wurzelklassen in `KIT_ROOTS`
   (`test/cssCascade.ts`), wenn sie ein `className` nimmt.
5. Teste sie mit Vitest daneben (`Name.test.tsx`): Rollen und Namen, jeder Zustand, die Tastatur,
   der Fokus hinein und hinaus.
6. Zeige sie in der Kit-Galerie in jedem Zustand (Darüber und Fokus nimmt der Bildvergleich auf) und
   trag sie in die Tabellen oben ein. Jede exportierte Komponente muss in der Galerie stehen:
   `src/kitGallery/gallery.test.tsx` nennt jede, die fehlt. Die einzigen Ausnahmen stehen auf der
   gemeinsamen Liste `INTERNAL` (`kitInternal.json`), jede mit einem Grund. Neue Fälle kommen in
   eine neue Gruppe, so bleiben die Bilder der vorhandenen Gruppen, wie sie sind.
7. Gib ihr ihre Seite auf ui.kalzit.dev (`site/ui`, dessen README sagt, wie): eine Seite je
   Komponentendatei mit Live-Beispiel, auf Englisch und Deutsch. Jede exportierte Komponente muss auf einer Seite
   stehen: `site/ui/tests/coverage.test.ts` nennt jede, die fehlt, mit derselben Liste `INTERNAL`.
8. Führe `npm run typecheck`, `npm run check`, `npx vitest run --maxWorkers=2 src/components
   src/styles` und die E2E- und Bildvergleichs-Specs der Kit-Galerie aus.
