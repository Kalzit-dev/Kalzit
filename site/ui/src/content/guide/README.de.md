<!-- source: sha256:3e43d423ccce08033e4c0d678bc243195af29058263f2f440052fb3889cb1d09 -->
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

| Bedarf                                                                  | Nimm                                                                                                                                                                       | Nicht                                                     |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Eine Aktion in Worten                                                   | `Button` (`primary` einmal je Ansicht, `secondary`, `ghost`, `danger`, `ghost-danger`, `link`; `size="small"` in Zeilen und Werkzeugleisten; `loading`, solange sie läuft) | ein gestaltetes `<button>` oder `<a>`                     |
| Ein Link, der wie ein Button aussieht                                   | `LinkButton`                                                                                                                                                               | `buttonClass()` an einem `<a>` in einem Bildschirm        |
| Etwas, das an oder aus ist und sofort gilt, in einer Leiste             | `Button` oder `IconButton` mit `pressed` (die Worte bleiben gleich; `detail` für eine Zahl dahinter)                                                                       | `aria-pressed` und ein Aussehen von Hand                  |
| Ein Nebenweg neben der Hauptaktion                                      | `Button` oder `LinkButton` mit `variant="link-muted"` („Wiederherstellungscode verwenden“, „Passwort vergessen?“)                                                          | ein kleiner grauer Link in einer eigenen Klasse           |
| „Zum Inhalt springen“                                                   | `SkipLink` (als Erstes in einem Layout, `target` ist sein `main`)                                                                                                          | ein Link mit Raute oder ein abgeschnittener Button        |
| Ein Wert oder Name, der ein Button ist und sich wie Text liest          | `ValueButton` (`look="value"` für Daten, die etwas setzen; `pressed`, `current`; `target` für das Zeigerziel); er fügt keine Höhe hinzu und passt so in gemessene Zeilen   | ein rohes `<button>` ohne seinen Rahmen                   |
| Eine Aktion als Icon                                                    | `IconButton` (sein `label` ist Name und Tooltip; `shortcut` zeigt die Tasten; `icon` nimmt auch eine Zeichnung aus einem anderen Satz)                                     | ein Icon in einem rohen Button                            |
| Ein Icon-Button mit einem Aussehen oder Zustand                         | `IconButton` mit `variant`, `shape="round"` für die Hauptaktion eines Kastens, `size`, `pressed` für an und aus, `disabledReason`                                          | ein eigener runder oder leuchtender Button                |
| Einige Aktionen hinter einem Button                                     | `ToolbarMenu` (`appearance="button"` mit Worten, sonst ein Icon)                                                                                                           | eine eigene Liste mit `role="menu"`                       |
| Eine Aktion mit ihren Varianten daneben                                 | `SplitButton` (`entries`, `header`; ohne Einträge ein einfacher Button)                                                                                                    | ein Button und ein Menü, die eine eigene Klasse verbindet |
| Ein Button mit eigenem Aussehen, der ein Menü öffnet                    | `MenuAnchor` mit `MenuTrigger` und `useMenuButton` (eine Karte, eine Kontozeile, das „Mehr“ einer Zeile); die Stelle bringt Aussehen und 44 px mit                         | `menu-anchor` und `aria-haspopup` von Hand                |
| Ein Dialog, geöffnet von einem Button mit eigenem Aussehen              | `DialogTrigger` (`onOpen`; die Stelle bringt Aussehen und 44 px mit)                                                                                                       | ein rohes `<button>` mit `aria-haspopup`                  |
| Der Kopf eines Dialogs, der als Ganzes durchsucht wird                  | `DialogSearchHead` mit `DialogSearchField`                                                                                                                                 | ein eigener Kopf mit einer rohen Sucheingabe              |
| Eine gerahmte Zeile, die in einem schmalen Fenster einen Teil einklappt | `DisclosureButton` mit `look="bar"`                                                                                                                                        | ein rohes `<button>` mit `aria-expanded`                  |
| Die Seitenleiste, den Drawer oder eine Gruppe zeigen oder verbergen     | `NavToggle` (`label`, `expanded`, `controls`, `dialog`; die Stelle bringt Aussehen und 44 px mit)                                                                          | ein rohes `<button>` mit `aria-expanded`                  |
| Aktionen per Rechtsklick oder langem Drücken                            | `ContextMenu` mit `useContextMenu` / `useRowContextMenu`                                                                                                                   | ein eigenes `onContextMenu`                               |
| Die Einträge eines Menüs                                                | `MenuEntry` (`action`, `radio`, `checkbox`, `link`, `separator`) über `MenuEntries`                                                                                        | von Hand gebaute `menu__item`-Zeilen                      |

`RowButton layout="entry"` ist ein Eintrag einer Liste in einem Popover (eine Eigenschaft, nach der du
filterst, eine Zeitquelle): der Name am Anfang, mit Auslassungspunkten gekürzt, wo er zu lang ist, eine
leisere Angabe am Ende (`detail`), `pressed` für den gewählten. Ein `MenuItem` mit Kindern
zeichnet eigenen Inhalt statt einer Beschriftung mit ihrem Platz für ein Icon (`current` kennzeichnet
einen Schritt eines Verlaufs): nur Text, Icons und Spans, nichts, das den Fokus oder einen eigenen
Klick nimmt.

### Auswahl und Eingabe

| Bedarf                                                                                        | Nimm                                                                                                                                                | Nicht                                                                          |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Ein beschriftetes Feld mit Hilfe und Fehler                                                   | `Field` um `Input`, `Textarea`, `NativeSelect` oder `Select`; `TextField` für den einfachen Fall                                                    | ein rohes `<input>` mit eigener Beschriftung                                   |
| Ein Text beliebiger Länge in einem Feld                                                       | `Textarea` mit `autoGrow` (`minRows`, `maxRows`)                                                                                                    | eine feste Höhe mit einem Griff                                                |
| Eine Nachricht schreiben und senden                                                           | `Composer` (`controls`, `note`, `disabledReason`; mit `busy` wird Senden zu Stopp)                                                                  | eine `Textarea` mit einem Button daneben                                       |
| Ein Link am Ende der Beschriftung eines Felds („Passwort vergessen?“)                         | `labelEnd` des `Field`                                                                                                                              | eine Zeile für die Beschriftung in einer eigenen Klasse                        |
| Eine Eingabe mit einer kleinen Aktion darin (Passwort zeigen, leeren)                         | `InputWithButton` (`pressed` für an und aus)                                                                                                        | ein Button, von Hand über eine `Input` gelegt                                  |
| Eine Eingabe, die in einem Feld Teil eines anderen Bedienelements ist (die Suche einer Liste) | `Input` mit `standalone` und eigenem `aria-label`                                                                                                   | ein rohes `<input>`, um der id des Felds zu entgehen                           |
| Ein Feld aus mehreren Bedienelementen (Zeilen mit Beschriftung, eine Liste zur Auswahl)       | `FieldGroup` (Legende, Hinweis und Fehler für die Gruppe)                                                                                           | ein eigenes Fieldset mit von Hand geschriebenem `field__label`                 |
| Eine Hinweis- oder Fehlerzeile für ein Bedienelement, das kein Feld umschließen kann          | `FieldHint`, `FieldError`                                                                                                                           | `<p className="field__error">` von Hand                                        |
| Der Name einer Gruppe mit eigener Anordnung (Zeilen einer Liste, umbrechende Checkboxen)      | `FieldLabel` (eine `legend` oder ein `span` für `aria-labelledby`)                                                                                  | `<legend className="field__label">`                                            |
| Felder untereinander                                                                          | `Form` (`onSubmit` sendet mit Eingabe; ohne es ein einfacher Kasten), `FormActions` für seine Buttons                                               | `<form className="form">`                                                      |
| Ein zweites Bedienelement in einem Feld                                                       | `FieldPart` im `Field` (eigene id, eigener Name)                                                                                                    | ein `aria-label` und eine id von Hand                                          |
| Eine von wenigen Möglichkeiten in Worten, in einem Formular                                   | `RadioGroup` mit `Radio`s (`description`, `detail`; `layout="row"`)                                                                                 | rohe Radio-Eingaben in einem eigenen Fieldset                                  |
| Eine Auswahl aus einer Liste                                                                  | `Select` (durchsuchbar, Popup des Kits) oder `NativeSelect` (lange, schlichte Listen)                                                               | `<select>`                                                                     |
| An oder aus, gilt sofort                                                                      | `Switch`                                                                                                                                            | eine Checkbox, die wie ein Schalter aussieht                                   |
| An oder aus in einem Formular, oder mehrere aus einer Liste                                   | `Checkbox` (`description`, `error`)                                                                                                                 | eine rohe Checkbox                                                             |
| Einer von zwei bis fünf Werten, gilt sofort                                                   | `SegmentedControl` (`size="small"` in Werkzeugleisten; `name` an einem Teil, der nur ein Icon ist); auch für einen Filter einer Ansicht, nie `Tabs` | Buttons mit `aria-pressed` in einer eigenen Gruppe                             |
| Eine Einstellung, die sofort gilt                                                             | `SettingRow` (Beschriftung, Hilfe, `state`, `error`, `width`, `layout="stacked"`) in einer `SettingCard`; `SettingRows` in einem Dialog oder Reiter | eine eigene Zeile mit einem Bedienelement am Ende, ein Badge für ihren Zustand |
| Einstellungen, die voneinander abhängen, mit einem Speichern                                  | `FormCard` (`headerEnd`, `result`, `actions`) um `Field`s, `Checkbox`en, `RadioGroup`s; Paare in einer `FieldRow`                                   | Zeilen wie für Einstellungen, die sofort gelten                                |
| Werte, die nur kalzit.toml oder die Umgebung setzt                                            | `FileValuesCard`, als Letztes auf der Seite                                                                                                         | ein deaktiviertes Bedienelement mit Schloss, ein Badge „gesperrt“              |
| Mehrere Werte aus einer Liste                                                                 | `MultiSelect` (Zusammenfassung, Checkboxen, Suche; `appearance="inline"` in einem Kasten, der den Rahmen hat)                                       | ein von Hand gebautes Menü aus Checkboxen                                      |
| Ein Filter, der mehr als eine Auswahl ist (ein Zeitraum, die selten gebrauchten Filter)       | `FilterPopover` in der `ListToolbar` (`value` im Rahmen; auf dem Telefon im Blatt)                                                                  | eine zweite Reihe mit Filterfeldern                                            |
| Mehrere Werte mit Zeichen oder einer Grenze                                                   | `MultiSelect`: `leading`, `detail`, `disabledReason` je Eintrag; `max`, `maxHint`, `soleAsText`                                                     | eine eigene Liste aus Checkboxen                                               |
| Eine Auswahl aus einer Liste, die der Server seitenweise ausgibt                              | `PagedSelect` (Laden, Fehler mit „Erneut versuchen“, „Mehr anzeigen“; `label` im Rahmen über einer Liste)                                           | ein `Select` mit einem Button daneben                                          |
| Eine Farbe aus wenigen                                                                        | `SwatchGroup` (`hideLabel`; `action` für einen Button „Eigene Farbe…“, der einen Dialog öffnet)                                                     | Radio-Eingaben und Beschriftungen von Hand                                     |
| Jede Farbe                                                                                    | `ColorInput` (Farbauswahl und Hex-Feld)                                                                                                             | `<input type="color">`                                                         |
| Ein Tag, aus einem Monat gewählt                                                              | `Calendar` (`min`, `max`; ein Tag oder ein Zeitraum) in einem `Popover` oder im Fluss eines Dialogs                                                 | `<input type="date">`, das in jedem Browser anders aussieht                    |
| Eine Datei, über einen Button in einer Zeile oder einem Formular                              | `FileButton`                                                                                                                                        | eine versteckte Dateieingabe und ein Button                                    |
| Eine Datei, abgelegt oder gewählt                                                             | `FileDrop` (`size="large"`, `tile`)                                                                                                                 | eine eigene Fläche zum Ablegen                                                 |
| Der runde Ausschnitt eines Bildes, der bleibt                                                 | `PictureCrop`, `CropPreview` (der Ausschnitt, wie ein Avatar ihn zeigt)                                                                             | ein Bild unter einer eigenen Maske                                             |
| Eine Suche mit ihrer Trefferliste (ein Schritt, eine Analyse, eine Einstellung)               | `useCombobox` mit `ComboboxField`, `ComboboxList` (`ComboboxPopup` für eine über der Seite)                                                         | eine Eingabe mit eigenem `role="listbox"`                                      |
| Mehrere aus einer durchsuchten Liste, jeder mit einer Zeile dazu                              | dasselbe mit `multiple` an der `ComboboxList` und `chosen` an den Einträgen                                                                         | eine Liste aus Checkboxen unter einer Suche                                    |
| Ein Wert, der unter mehreren gewählt werden kann (ein Filter, ein Vorschlag)                  | `Tag` mit `selected` und `onToggle`                                                                                                                 | eine eigene Chip-Klasse                                                        |
| Mehrere freie Werte in einem Feld (Namen, Adressen)                                           | `TagInput` in einem `Field` (`suggestions`, `separators`, `busy`, `readOnly`)                                                                       | Chips und eine Eingabe in einem eigenen Rahmen                                 |
| Die Filter, die gelten, jeder in einem Popup geändert                                         | `FilterChips`, `FilterChip`, `FilterChipPart`; das Popup ist ein `Popover` (`initialFocus`)                                                         | ein eigener Chip mit Buttons darin                                             |
| Ein Wert, der entfernt werden kann (ein Label, ein Filter)                                    | `Tag` mit `onRemove` und `removeLabel`                                                                                                              | ein Chip mit eigenem Schließen-Button                                          |

### Zustand und Fakten zeigen

| Bedarf                                                 | Nimm                                                                                                                                                                                  | Nicht                                   |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Ein kurzes Wort oder eine Zahl                         | `Badge` (`neutral`, `quiet`, `outlined`; `danger` und `warning` nur für einen Problemzustand, immer mit seinem Wort)                                                                  | eine eigene `*-badge`-Klasse            |
| Ein Wert, der zu etwas gehört (`region = eu`)          | `Tag` (`mono` für Code und Labels)                                                                                                                                                    | ein eigener Chip                        |
| Eine Meldung in der Seite                              | `Notice` (`info`, `success`, `warning`, `danger`); `strip` von Rand zu Rand                                                                                                          | ein farbiger Kasten                     |
| Ein Fehler, der zu keinem Feld gehört                  | `FormAlert`                                                                                                                                                                           | ein roter Absatz                        |
| Ein ruhiger Hinweis unter einem Bedienelement          | `Hint`                                                                                                                                                                                | gedämpfter Text in einer eigenen Klasse |
| Eine Zahl einer Übersicht                              | `FigureTile` in `FigureTiles` (`onPress`, `pressed` zum Filtern; `pairs` für vier): gleichmäßige Reihen, keine Kachel allein; keine auf einer leeren Seite                            | eine eigene Kachel                      |
| Ein Zustand am Anfang einer Zeile                      | `StatusDot` (`danger`, `warning`, `success`, `muted`, `none`), neben dem Wort, das ihn nennt                                                                                          | eine eigene Klasse `*__dot`             |
| Fortschritt                                            | `Progress`                                                                                                                                                                            | ein eigener Balken                      |
| Was getan wurde, Schritt für Schritt                   | `StepList` mit `Step`s (`status`, `meta`, Einzelheiten zum Aufklappen; `live`, um sie anzusagen)                                                                                      | eine Liste mit Icons von Hand           |
| Fakten als Begriffe und Werte                          | `FactList` (`columns="stacked"`, `size`)                                                                                                                                              | eine `<dl>` mit eigenen Klassen         |
| Laden                                                  | `Skeleton`                                                                                                                                                                            | ein eigener Spinner                     |
| Eine Tabelle, ein Diagramm oder ein Graph im Fließtext | `ResultFrame` (`label`, `views`, `onEnlarge`, `note`, `height`, `state`, `variant="pane"` daneben)                                                                                    | eine `Card` mit eigenem Kopf            |
| Der Typ einer Datenquelle                              | `SourceMark` (`label`, wo es allein steht)                                                                                                                                            | ein Logo oder Buchstaben von Hand       |
| Hier ist noch nichts                                   | `EmptyState` mit seiner einen Aktion, so breit wie die Liste, für die er steht, der Text am linken Rand (`steps`: der Weg zum ersten Eintrag, neben dem Text, wo Platz ist); in einer `Card` hat er keinen eigenen Grund (die Karte ist der Kasten), und eine Liste, die nur leer ist, darf das in einer ruhigen Zeile sagen | ein einzelner Satz                      |
| Tasten                                                 | `Kbd`                                                                                                                                                                                 | `<kbd>` mit einer eigenen Klasse        |
| Fließtext, vor allem von einem Modell                  | `Prose` (`text` als Markdown, nie HTML; `streaming`, `muted`, `announce="sentences"`)                                                                                                 | eine eigene Darstellung                 |
| Code oder eine Abfrage zum Lesen                       | `CodeBlock` (`caption`, `copyLabel`, `maxLines`, `wrap`); `QueryPreview` in einem Dialog, der sie speichert                                                                           | ein eigenes `<pre>`                     |
| Eine Person                                            | `Avatar`                                                                                                                                                                              | Initialen oder ein Bild in einem eigenen Kreis |
| Wer gerade da ist, nebeneinander | `AvatarRow` (`people`, `shown`, `onOpen` öffnet die Liste aller) | überlappende Avatare von Hand |

### Aufbau

| Bedarf                                                                                    | Nimm                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Nicht                                                                                      |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Eine Seite, deren Name schon in der oberen Leiste steht                                   | `Page` mit `titleHidden` (die h1 nur für Screenreader); ein Zustand der Seite als `mark` an ihrer Ebene des Pfads                                                                                                                                                                                                                                                                                                                                                                         | eine von Hand versteckte h1                                                                |
| Eine Seite mit Titel und Aktionen                                                         | `Page` (`width="full"` für Listen und Kacheln: Kopf, Leiste und Inhalt haben denselben linken und rechten Rand, nichts steht in der Mitte; `help`: ein `HandbookLink` am Ende der Einleitung; `action`: die eine Hauptaktion; `menu`: der Rest hinter „...“; `back`: ein `BackLink` zur Seite darüber), `PageActions`, `Breadcrumbs`; `PageHeader` in einem eigenen Rahmen (`PageFrameContext`: der Rahmen benennt die Seite und platziert ihre Aktionen). Der Weg zurück zur Seite darüber ist ein `BackLink` über dem Titel; die eigene Leiste eines Werkzeugs (der Panel-Editor) hat keinen Titel, dort ist er ein Button | eine eigene Kopfzeile, ein Handbuch-Button, ein Zurück-Button                              |
| Ein Abschnitt mit eigener Aktion                                                          | `Card` (Kopf mit der Aktion), `CardGrid`                                                                                                                                                                                                                                                                                                                                                                                                                                                  | eine lose Zeile unter dem Titel                                                            |
| Ein Block von Start                                                                       | `StartBlock` (`count`, `entries`, `state`: lädt, leer, Fehler, fehlt, ohne Verbindung)                                                                                                                                                                                                                                                                                                                                                                                                    | eine `Card` mit eigenen Zuständen                                                          |
| Blöcke über die ganze Breite, jeder in eigenen Zellen                                     | `BlockGrid` mit einem `StartBlock` je Platz (`items`, `narrowOrder` für das Telefon)                                                                                                                                                                                                                                                                                                                                                                                                      | ein Raster mit eigenen Spalten                                                             |
| Eine Reihe von Bedienelementen, die eine Zeile bleiben muss                               | `Toolbar` mit `ToolbarGroup`s aus `ToolbarItem`s (`fold` und `menuEntry` nach „Mehr“, `shortFrom` für ein kürzeres Wort), `ToolbarDivider`                                                                                                                                                                                                                                                                                                                                                | Container-Abfragen und versteckte Kopien je Bildschirm                                     |
| Ein Editor mit Umschalter, Aktionen, Optionen und Hilfe                                   | `EditorFrame` (`head`, `headEnd`, `assist`, `fields`, `error`, `foot`, `status`, `help`)                                                                                                                                                                                                                                                                                                                                                                                                  | ein Rahmen, ein Hinweis und eine Hilfezeile je Editor                                      |
| Eine Seite mit Fließtext                                                                  | `Page` mit `width="reading"` (`footer` bleibt am unteren Rand, `aside` daneben)                                                                                                                                                                                                                                                                                                                                                                                                           | eine von Hand zentrierte Spalte                                                            |
| Eine Liste von Dingen                                                                     | `List` und `Row` (`entry` für einen Eintrag, der sich öffnet: zwei Zeilen auf dem Telefon; `more` für das, was die Zeile darunter aufklappt), unter einer `ListToolbar` (`ListSearch`, `size="small"` für eine Suche in einer Leiste über einem Ergebnis; `filters` auf dem Telefon hinter einem Button, `tabs` mit Zahlen für mehrere Listen, `result` für die Zahl der Einträge, `actions`), `Pagination`; über die ganze Breite `columns` in einer `ListArea`, jede Zeile mit denselben Angaben in derselben Reihenfolge und `null` für eine, die sie nicht hat                                                                               | `<ul>` mit eigenen Zeilen, beschriftete Filterfelder, eine Auswahl, die die Liste wechselt |
| Nur so viele Zeilen, wie passen                                                           | `FitList` mit `Row`s, an einem Platz mit eigener Höhe (`total`, `link`, `linkLabel`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | eine rollende Liste, eine feste Zahl von Zeilen                                            |
| Zeilen und Spalten                                                                        | `Table` und ihre Teile (sortierbar, kompakt, auf Telefonen gestapelt); über die ganze Breite `shared` in einem `TableScroll`: `TableHeader` mit `share="name"` für zwei Anteile, `numeric` für Zahlen, `step={2}` ab 1500 px und `step={3}` ab 2600 px Breite der Liste, `ListStep` für das, was dann aus einer anderen Zelle auszieht. Nur Werte, die die Liste schon hat und diese Person sehen darf                                                                                                                                                                                                                                                                                                                                                                                                                     | `<table>` mit eigenen Klassen                                                              |
| Der Kopf einer Spalte, die sortiert                                                       | `TableHeader` mit `sort`; `SortButton` nur in einer Tabelle, die nicht das Kit zeichnet (gemessene Zeilen, die Legende eines Diagramms)                                                                                                                                                                                                                                                                                                                                                   | ein Button mit einem Pfeil von Hand                                                        |
| Ein Eintrag einer Legende neben ihrem Diagramm                                            | `LegendKey` (`shown` blendet aus und ein, `onClick` allein wählt aus, ohne beides erklärt er)                                                                                                                                                                                                                                                                                                                                                                                             | ein Button mit einem Farbfeld von Hand                                                     |
| Eine Zahl, die du an ihrer Wirkung beurteilst (eine Größe, ein Zeitpunkt)                 | `Slider` (`valueText` für einen Wert in Worten)                                                                                                                                                                                                                                                                                                                                                                                                                                           | `<input type="range">`                                                                     |
| Ein Teil eines Bereichs, beide Enden an den Daten darüber beurteilt                       | `RangeSlider`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | zwei `<input type="range">` übereinander                                                   |
| Der Punkt eines Bildes, der bei jedem Zuschnitt sichtbar bleibt                           | `FocusPointField`                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | ein Bild mit einem Klick-Handler                                                           |
| Eine ganze Zahl, getippt oder um eins bewegt                                              | `NumberStepper`; `NumberInput`, wo sie nur getippt wird                                                                                                                                                                                                                                                                                                                                                                                                                                   | eine Eingabe zwischen zwei Buttons von Hand                                                |
| Zwei bis vier Wege, je mit einem Satz                                                     | `ChoiceCard` in einer `RadioGroup` (`mark` für ein Icon, `onConfirm` für einen Doppelklick)                                                                                                                                                                                                                                                                                                                                                                                               | Buttons mit `role="radio"`                                                                 |
| Eine Wahl nach dem Aussehen (eine Darstellung)                                            | `PictureTile` in einer `RadioGroup`, deren `columns` sie anordnen (`unavailable` mit dem Grund als `hint` und einer `action`, die hilft, `badge`, `layout="row"`)                                                                                                                                                                                                                                                                                                                         | ein Radio in einer Beschriftung mit einem Bild                                             |
| Aktionen als Kacheln, Icon über Name                                                      | `ActionTile`                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | ein Kachel-Button von Hand                                                                 |
| Eine Zeile einer Liste, die als Ganzes ein Button ist                                     | `RowButton` (`pressed`, `layout="stack"` für mehrere Zeilen, `entry` in einem Popover, `tone="danger"`)                                                                                                                                                                                                                                                                                                                                                                                   | ein Button über die ganze Breite von Hand                                                  |
| Ein Badge, das öffnet, wofür es steht                                                     | `BadgeButton` (`target` für seinen Ort, `bare` für eine ruhige Notiz in einem Kopf)                                                                                                                                                                                                                                                                                                                                                                                                       | ein Pillen-Button von Hand                                                                 |
| Die Zeile, die einen woanders angeordneten Teil öffnet (ein Raster, Zeilen einer Tabelle) | `DisclosureButton`; wo sich der Teil direkt darunter in einem Block öffnet, `Disclosure` oder `DisclosureSection`                                                                                                                                                                                                                                                                                                                                                                         | ein Button mit einem Winkel von Hand                                                       |
| Der Winkel einer Baumzeile (ein Baum-Raster, Zeilen mit fester Höhe)                      | `TreeToggle`, und `TreeLeaf` in einer Zeile, unter der nichts ist                                                                                                                                                                                                                                                                                                                                                                                                                         | ein Button mit einem Winkel von Hand                                                       |
| Der Platz, an dem das Nächste stehen würde                                                | `AddPlace` (`size="area"` am Ende einer Arbeitsfläche)                                                                                                                                                                                                                                                                                                                                                                                                                                    | ein gestrichelter Button von Hand                                                          |
| Einer von wenigen Wegen, nach etwas Erledigtem weiterzumachen                             | `NextStepButton`; `NextStepContent` in einem `Link` mit `nextStepClass`                                                                                                                                                                                                                                                                                                                                                                                                                   | ein Button mit Icon und zwei Zeilen von Hand                                               |
| Ansichten einer Sache                                                                     | `Tabs` und `TabPanel` (`count` für eine Zahl, `disabled` für einen Reiter, der gerade nicht verfügbar ist, `size="small"` in Bereichen, `appearance="frame"` für einen Rahmen über die Seite); nur für Ansichten einer Seite, ein Wert oder Filter ist ein `SegmentedControl`                                                                                                                                                                                                             | ein eigenes `role="tablist"`                                                               |
| Seiten eines Bereichs als Reiter                                                          | `TabLinks` (Links mit eigener Adresse, die aktuelle Seite markiert)                                                                                                                                                                                                                                                                                                                                                                                                                       | ein `<nav>` aus Links mit von Hand geschriebenem `tabs__tab`                               |
| Mehr, das weggeklappt ist                                                                 | `Disclosure`; `DisclosureSection` für einen Teil eines Formulars unter einer Überschrift, geschlossen mit einer Zusammenfassung (`size="small"` in einem Bereich)                                                                                                                                                                                                                                                                                                                         | `<details>` oder ein selbst gebautes `aria-expanded`                                       |
| Eine Zeile, die sich aufklappt                                                            | `Disclosure` mit `variant="line"` (`meta`, `warning`, `status="running"`, `open`)                                                                                                                                                                                                                                                                                                                                                                                                         | ein Text-Button und ein versteckter Kasten                                                 |
| Zwei Teile mit veränderbarer Größe                                                        | `Splitter`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | ein eigener Griff zum Ziehen                                                               |
| Text, der lang sein kann                                                                  | `CutText`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `text-overflow` in einer eigenen Klasse                                                    |

### Ebenen

| Bedarf                                                           | Nimm                                                                                                                                                                     | Nicht                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Eine Frage vor etwas, das sich nicht zurücknehmen lässt          | `ConfirmDialog` (der Fokus beginnt auf Abbrechen; `alert` für Endgültiges)                                                                                               | ein `Dialog` mit eigenen Buttons                    |
| Ein Formular in einem Dialog                                     | `FormDialog` (Felder, Abbrechen, ein Absenden mit dem Wort der Aktion; `busy`, `error`, `danger`)                                                                        | ein `Dialog` mit von Hand gebautem Formular und Fuß |
| Ein eigener Dialog (ein Arbeitsbereich, Schritte)                | `Dialog` (`size`, `footer`, `onSubmit`, `initialFocus`)                                                                                                                  | `role="dialog"` an einem `div`                      |
| Details neben der Seite (ein Seitenblatt)                        | `Drawer` (`edge="bottom"`: ein Blatt von unten, für ein Ergebnis auf dem Telefon)                                                                                        | ein eigenes festes Panel                            |
| Details, die neben der Seite bleiben                             | `Drawer` mit `docked` und `onDock` (`headerEnd`, `footer`)                                                                                                               | eine eigene Spalte                                  |
| Eine Aktion über dem Text, zu dem sie gehört                     | `FloatingAction` im Fuß einer Lese-`Page` (`focusAfter`)                                                                                                                 | ein eigener fester Button                           |
| Fakten oder einige Bedienelemente neben einem Button             | `Popover` (`align`, `size`, `initialFocus`; `hideTitle`, wo der Button ihn schon nennt; `sheet` für ein hohes auf dem Telefon, `detached`, wo die Stelle es abschneidet) | ein eigenes Popup                                   |
| Fakten, die erscheinen, solange der Zeiger auf einem Button ruht | `Popover` mit `takesFocus={false}`, bis der Button gedrückt wird, `detached`, `closesOnMove`                                                                             | ein Kasten, der beim Darüberfahren den Fokus nimmt  |
| Der Name eines Bedienelements bei Darüberfahren und Fokus        | der Tooltip von `IconButton` oder `WithTooltip` um ein Bedienelement                                                                                                     | `title` allein                                      |
| Ein Text von einigen Zeilen über etwas (eine Beschreibung)       | `Toggletip`                                                                                                                                                              | ein eigenes `role="tooltip"`                        |
| Eine Nachricht, dass etwas geschehen ist                         | `showToast` / `showErrorToast` (`lib/toasts`)                                                                                                                            | ein eigenes Banner                                  |

`FloatingTooltip` ist die Platzierung für Tooltips und die Werteanzeige von Diagrammen;
Bildschirme nutzen sie nicht direkt, außer für Überlagerungen von Diagrammen (der Tooltip der
Zeitreihe).

## Tastatur und Screenreader

Jede Komponente bringt ihre Tastaturbedienung mit; ein Bildschirm fügt keine eigene hinzu.

- **Composer**: Eingabe sendet, Umschalt+Eingabe beginnt eine neue Zeile, ein Wort, das eine
  Eingabemethode gerade zusammensetzt, bekommt beide Tasten; Esc im Feld stoppt eine laufende
  Antwort (eine offene Ebene nimmt Esc zuerst). Senden und Stopp sind ein Button, so bleibt der
  Fokus darauf; gesperrt sagt er, warum. `compact` ist eine Zeile, bis das Feld den Fokus oder einen
  Text hat; dann sind seine Buttons da und bleiben.
- **IconButton** mit `disabledReason`: bleibt in der Tab-Reihenfolge, liest den Grund vor, tut
  nichts.
- **Disclosure**, `variant="line"`: ein Button mit `aria-expanded`, benannt durch den ganzen Satz
  mit seinen Angaben; geschlossener Inhalt bleibt in der Seite, und die Suche des Browsers öffnet
  ihn. Für einen Satz im Fließtext, der sich direkt darunter öffnet. Die Zeile, die einen woanders
  angeordneten Teil öffnet (ein Raster, Zeilen einer Tabelle), ist ein `DisclosureButton`.
- **StepList**: Jeder Schritt sagt seinen Zustand in einem Wort; `live` nur, wo die Seite die
  Schritte nicht selbst ansagt.
- **Dialoge, Seitenblätter**: Beim Öffnen geht der Fokus hinein (zum ersten Feld oder zu
  `data-autofocus`), Tab bleibt darin, Esc schließt nur die oberste Ebene, der Fokus kehrt zum
  Auslöser zurück. Esc und Zurück behalten Getipptes in einem Dialog und sagen es; Abbrechen
  verwirft es.
- **Popover**: ein nicht modaler Dialog; der Fokus geht zu seiner Überschrift (oder zu
  `initialFocus`); Esc bringt den Fokus zurück zum Button, ein Klick daneben oder Tab hinaus
  schließt ihn. `detached`: Tab über eines der Enden hinaus schließt ihn und geht zurück zum
  Button. `takesFocus={false}`: Der Fokus bleibt, und Esc schließt ihn trotzdem. `returnsToOpener`:
  Der Fokus geht zurück zu dem Element, das ihn geöffnet hat, nicht immer zum Button.
- **Drawer** mit `docked`: nicht modal, Tab geht also hindurch und Esc lässt ihn offen; seine Nadel
  behält den Fokus, wenn der Drawer den Platz wechselt. Auf dem Telefon ist er geschlossen, bis ihn
  jemand öffnet (`open`), und dann modal. `onClose` sagt, welcher geschlossen wurde: `column` löst
  `docked`, `modal` nur `open`. Ihn auf dem Telefon zu schließen löst ihn also nicht. `headerBelow`
  bleibt stehen, während der Inhalt scrollt.
- **FloatingAction**: Verschwindet sie, während der Fokus der Tastatur auf ihr liegt, geht er zu
  `focusAfter`.
- **Menüs** (`ToolbarMenu`, `ContextMenu`): Pfeiltasten, Pos1 und Ende bewegen, Tippen springt, Esc
  und Tab schließen, nach einer Wahl kehrt der Fokus zum Button zurück.
- **MenuTrigger**: Ein Klick öffnet und schließt; Pfeil nach unten und Pfeil nach oben öffnen beim
  ersten und beim letzten Eintrag; im Menü die Tasten jedes Menüs. Ein Menü, das woanders in der
  Seite steht, nimmt auch `useFloatingMenu`, damit Tab zum Button zurückkommt.
- **NavToggle**: ein Button mit `aria-expanded`.
- **Toolbar**: eine benannte Gruppe (`role="group"`, nicht `toolbar`): Jedes Bedienelement behält
  seinen eigenen Tab-Halt und seine eigenen Tasten. Rückt das fokussierte Element ein, geht der Fokus
  zu „Mehr“, und wieder zurück.
- **SplitButton**: zwei Tab-Halte, jeder mit seinem Namen; der zweite öffnet ein Menü.
- **Tabs**: ein Tab-Halt (wandernder Tabindex); Pfeiltasten, Pos1 und Ende bewegen und wählen und
  überspringen deaktivierte Reiter.
  Auf dem Telefon sind sie eine Auswahl, wo sie nicht hineinpassen; `showCounts` nennt darunter die
  Zahlen der anderen Reiter, für Zahlen, die man ohne Öffnen der Liste kennen soll.
- **Row**: mehrere kurze Angaben als `facts` übergeben, nicht als ein zusammengesetztes `meta`: Eine
  Zeile bricht dann nur zwischen zweien um, und `strong` hebt die hervor, die nicht untergehen darf.
  Ein `entry` zeigt auf dem Telefon eine Zeile davon, deshalb stehen die wichtigen vorn.
- **SegmentedControl**: eine `radiogroup` mit einem Tab-Halt; Pfeiltasten bewegen und wählen.
  Ein Teil mit einem `name` zeigt ihn als Tooltip des Kits, wenn der Zeiger oder der Tastaturfokus
  darauf steht.
- **MultiSelect**: ein Button mit einem Menü aus Checkboxen; die Pfeiltasten bewegen, Leertaste oder
  Eingabe schaltet um und das Menü bleibt offen, Esc oder Tab schließt es. Eine lange Liste hat eine
  Suche, die beim Öffnen den Fokus bekommt, und was sie findet, wird angesagt. Auf dem Telefon ist
  eine lange Liste ein Blatt von unten. Ein Eintrag, der sich nicht wählen lässt, bleibt mit seinem
  Grund in der Reihenfolge der Pfeiltasten; das Erreichen von `max` wird angesagt.
- **PagedSelect**: ein `Select`; der Fokus geht zu ihm, wenn „Mehr anzeigen“ oder „Erneut versuchen“
  verschwindet, und die Zahl der geladenen Einträge wird angesagt. Gib `valueLabel` für einen Wert,
  der auf einer späteren Seite stehen kann.
- **RadioGroup**: ein Tab-Halt; die Pfeiltasten bewegen und wählen, auch an anderen Bedienelementen
  zwischen den Radiobuttons vorbei.
- **Combobox**: ein Tab-Halt, das Feld; die Pfeiltasten bewegen durch die Liste und um ihre Enden
  herum, Eingabe wählt, Esc tut, was `onEscape` sagt. Wo die Liste zeigt, was gewählt ist
  (`selected`), wählen die Pfeiltasten sofort und überspringen deaktivierte Einträge; sonst wird ein
  deaktivierter Eintrag mit seinem Grund vorgelesen. `start` sagt, wo die Marke zuerst steht,
  `waiting` hält Eingabe zurück, solange die Einträge zur vorigen Suche gehören, und der `status` des
  Felds liest die Anzahl vor. Mit `multiple` werden die gewählten Einträge als ausgewählt angesagt,
  und eine erneute Wahl nimmt sie heraus. Eine Befehlspalette ist
  `ComboboxField look="line" type="text"` über `ComboboxList layout="commands"`; mit
  `holds: "place"` bleibt eine Marke, deren Eintrag weg ist, an ihrer Stelle, und Tippen ruft
  `rest()` auf.
- **ListSearch**: zwei Tab-Halte, solange etwas getippt ist, das Feld und der Button, der es leert;
  der Fokus geht zurück ins Feld.
- **InputWithButton**: zwei Tab-Halte, die Eingabe und dann ihr Button; der Name des Buttons bleibt
  gleich, `aria-pressed` sagt, ob er an ist.
- **SkipLink**: der erste Tab-Halt, unsichtbar, bis er den Fokus hat; Eingabe setzt den Fokus auf
  sein `target`.
- **Slider**: der des Systems: Die Pfeiltasten bewegen um einen Schritt, Bild auf und Bild ab
  weiter, Pos1 und Ende an die Grenzen; `valueText` wird statt der Zahl vorgelesen.
- **PictureCrop**: ein Tab-Halt; die Pfeiltasten verschieben den Ausschnitt, mit Umschalt weiter,
  Bild auf und Bild ab machen das Bild größer und kleiner. `describedBy` nennt den Text, der das sagt.
- **AvatarRow**: eine benannte Gruppe; jeder Avatar und „+n“ ist ein Tab-Halt, der dieselbe Liste
  öffnet, und sein Name sagt, wer es ist und was die Person tut. Kommt oder geht jemand, wird nichts
  vorgelesen.
- **FocusPointField**: Die Pfeiltasten bewegen den Punkt um 5 Prozent; die Zahlenfelder nehmen jeden
  ganzen Wert.
- **RangeSlider**: zwei Tab-Halte, jeder mit den Tasten eines `Slider`; jeder Griff hält am anderen
  an.
- **NumberStepper**, **NumberInput**: Tippen und die Pfeiltasten ändern nur den Text; er gilt mit
  Eingabe oder beim Verlassen des Felds. Eingabe sendet das umgebende Formular nicht. Die zwei Buttons
  bewegen sofort um eins und behalten an einer Grenze den Fokus (`aria-disabled`).
- **useNumberText**: ein `Input` für eine Zahl, die schon beim Tippen gilt, für eine Option mit
  Vorschau. Der Text bleibt, bis du das Feld verlässt oder Eingabe drückst; außerhalb der Grenzen
  gilt die nächste erlaubte Zahl, und `note` nennt sie (gib sie dem Feld als `hint`), `said`
  dasselbe für eine höfliche Live-Region. `settleNumberDrafts()` übernimmt das Getippte, bevor ein
  Tastenkürzel speichert.
- **Input** vom Typ number: Das Mausrad scrollt die Seite und ändert nie die Zahl.
- **ValueButton**, **LegendKey**: Buttons; `pressed` und `shown` werden als gedrückt angesagt.
- **ChoiceCard**, **PictureTile**: Radiobuttons ihrer `RadioGroup`; ein Doppelklick auf eine Karte
  bestätigt nur mit `onConfirm`, was für die Tastatur der Hauptbutton des Dialogs tut. Eine
  Kachel mit `unavailable` ist `aria-disabled`: erreichbar, ihr Grund wird vorgelesen, aber nicht
  wählbar; ihre `action` ist ein eigener Button danach.
- **RowButton**, **BadgeButton**, **AddPlace**, **NextStepButton**: Buttons.
- **TreeToggle**: kein Tab-Halt; die Zeile, in der er steht, hat den Fokus, und der Baum öffnet und
  schließt sie mit den Pfeiltasten.
- **DisclosureButton**: ein Button mit `aria-expanded`, für einen woanders angeordneten Teil (ein
  Raster, Zeilen einer Tabelle).
- **Form**: Eingabe in einem Feld sendet es, nur mit `onSubmit`. Gib `onSubmit` von Anfang an oder
  nie: Kommt oder geht es, werden die Felder neu gebaut und verlieren das Getippte.
- **Calendar**: ein `grid` aus Buttons mit einem Tab-Halt. Die Pfeiltasten bewegen um einen Tag oder
  eine Woche, Bild auf und Bild ab um einen Monat und mit Umschalt um ein Jahr, Pos1 und Ende an die
  Enden der Woche; Eingabe oder Leertaste wählt. Jeder Tag wird mit Wochentag und ganzem Datum
  vorgelesen, heute und die gewählten Tage als solche; nichts bewegt sich über `min` und `max` hinaus.
- **SwatchGroup**: Radiobuttons, ein Tab-Halt; die Pfeiltasten bewegen und wählen. **ColorInput**:
  die Farbauswahl des Browsers, dann das Hex-Feld; seine Zeile wird ruhig angesagt.
- **FileDrop**: eine Dateieingabe, Eingabe und Leertaste öffnen also die Auswahl; mit `busy` behält
  sie den Fokus.
- **Prose** mit `announce="sentences"`: Ein ruhiger Live-Bereich bekommt jeden fertigen Satz eines
  ankommenden Texts, nie ein Token und keinen Code; Text, der von Anfang an dastand, wird nicht
  vorgelesen.
- **Prose**: Code und Tabellen in einer Antwort sind benannte Tab-Halte, solange sie breiter als der
  Text sind.
- **CodeBlock**: ein Tab-Halt nur, solange er scrollt; der Button für den Rest sagt, ob er offen ist.
- **Tag**: Ein wählbares Tag ist ein Umschalt-Button (`aria-pressed`), eines mit `onPress` ein
  einfacher Button; ein entfernbares Tag hat einen benannten Button zum Entfernen.
- **TagInput**: Eingabe fügt hinzu, auch jede Zeile einer eingefügten Liste und mit `separators`
  jeden Teil dazwischen; die Rücktaste in der leeren Eingabe nimmt das letzte Tag weg; der Button zum
  Entfernen jedes Tags ist ein Tab-Halt. Mit `busy` wartet es auf das laufende Speichern; eine
  inzwischen eingefügte Liste kommt danach dazu. Werte, die eine Stelle nicht nimmt, gehen als Liste
  zurück in `value`, so bleibt jeder ein Wert. Nach dem Entfernen geht der Fokus zum nächsten,
  zuletzt zur Eingabe.
- **FilterChips**: Jeder Teil und jeder Button zum Entfernen ist ein Tab-Halt; nach dem Entfernen
  geht der Fokus zum nächsten Chip, zuletzt zu `afterLast`.
- **Toggletip**: Der Text ist jederzeit die Beschreibung des Buttons; er erscheint bei
  Darüberfahren und Fokus, bleibt nach einem Druck offen und schließt beim nächsten Druck, mit Esc
  oder wenn der Fokus geht.

## Eine Komponente hinzufügen

1. Sieh zuerst auf dieser Seite und in der Galerie nach: Meist ist der Bedarf eine Variante einer
   vorhandenen Komponente. Eine neue Variante ist besser als eine neue Komponente.
2. Nimm das Aussehen vom neuesten freigegebenen Board in `docs/design/blueprint/`, das sie zeichnet.
   Ein neues Aussehen braucht zuerst ein Board.
3. Schreibe `Name.tsx` und `name.css` hier. Das Stylesheet legt seine Regeln in `@layer kit.parts`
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
