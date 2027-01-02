# The Kalzit kit

Every screen of Kalzit is built from the components in this folder. It becomes the package
`@kalzit/ui` in M9 (board KitCss087, D11); until then it stays `ui/src/components`. There is no
external component library, and none will be added. The kit gallery (`ui/src/kitGallery`, a build
with `KALZIT_KIT_GALLERY=1` or the development server) shows each component in every state; this
page says when to use which.

## Rules for every screen

- **Kit components only.** No raw `<button>`, `<input>`, `<textarea>`, `<select>`, no own
  `role="dialog"`, `"menu"`, `"listbox"` or `"tooltip"`, and no hand-written kit classes
  (`className="button button--primary"`). The guards in `kit.test.ts` (kit classes per file) and
  the raw-element baseline only shrink; they reach zero at the end of the migration (step G).
- **Look through props, place through `className`** (D4). A component's look comes from its
  props and variants. `className` on a kit component may only place it: margin, grid, flex, order,
  alignment, widths. Never restyle a kit class or an inner part from an area's sheet; the cascade
  guard (`styles/cascade.test.ts`) blocks it. If a look is missing, add a variant to the kit.
- **Tokens only.** Colors, spacing, sizes, radii, font sizes, weights and durations come from
  `styles/tokens.css`. A new size gets a token with a comment saying where it is used.
- **No accent frames for state.** Selected, active, current and chosen are shown with a quiet
  neutral tint (`--bg-active`) and a stronger text weight. Never an accent-colored border,
  outline, left bar, glow or gradient border, and never a colored bar on the left, graph nodes
  included. `styles.test.ts` fails on a new one.
- **Focus only on `:focus-visible`**, neutral, from `base.css`. A component that clips its parts
  draws the ring inside (`outline-offset` negative); it never adds its own color.
- **Every text through i18n**, in German with "du" and in English. The kit's own words
  ("Schließen", "Abbrechen") come from `common.*`; a screen passes its words in as props.
- **Header actions.** Page actions stay in the page's title row, top right (`Page`,
  `PageActions`). A section with its own action is a `Card` with that action in its header, never
  a bare full-width row under the title. The heading takes the free space (`flex: 1`), so actions
  never wrap under a long lead. A dialog has one Close, the X in its title line; its footer holds
  only real actions.
- **Themes and forced colors.** Each component works in all six themes (light and dark, their
  variants, high contrast) and under `forced-colors: active`: a state
  that a fill shows there gets `Highlight`/`HighlightText` or a `CanvasText` frame.

## Which component

### Actions

| Need                                                   | Use                                                                                                                                                             | Not                                         |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| An action in words                                     | `Button` (`primary` once per view, `secondary`, `ghost`, `danger`, `ghost-danger`, `link`; `size="small"` in rows and toolbars; `loading` while it runs)        | a styled `<button>` or `<a>`                |
| A link that looks like a button                        | `LinkButton`                                                                                                                                                    | `buttonClass()` on an `<a>` in a screen     |
| Something that is on or off, applies at once, in a bar | `Button` or `IconButton` with `pressed` (the words stay the same; `detail` for a number after them)                                                             | `aria-pressed` and a look by hand           |
| A side path beside the main action                     | `Button` or `LinkButton` with `variant="link-muted"` ("Use a recovery code", "Forgot password?")                                                                | a small gray link in a local class          |
| "Skip to content"                                      | `SkipLink` (first in a layout, `target` is its `main`)                                                                                                          | a hash link or a clipped button             |
| A value or a name that is a button and reads as text   | `ValueButton` (`look="value"` for data that sets something; `pressed`, `current`; `target` for the pointer target); it adds no height, so it fits measured rows | a raw `<button>` with its frame taken off   |
| An action as an icon                                   | `IconButton` (its `label` is the name and the tooltip; `shortcut` shows the keys; `icon` also takes a drawing of another set)                                   | an icon in a raw button                     |
| An icon button with a look or state                    | `IconButton` with `variant`, `shape="round"` for a box's main action, `size`, `pressed` for on and off, `disabledReason`                                        | an own round or lit button                  |
| A few actions behind one button                        | `ToolbarMenu` (`appearance="button"` with words, else an icon)                                                                                                  | an own `role="menu"` list                   |
| An action with variants of it beside it                | `SplitButton` (`entries`, `header`; without entries a plain button)                                                                                             | a button and a menu joined by a local class |
| A button of its own look that opens a menu             | `MenuAnchor` with `MenuTrigger` and `useMenuButton` (a card, an account row, a row's "more"); the place brings look and 44 px                                   | `menu-anchor` and `aria-haspopup` by hand   |
| Open a dialog from a button of its own look            | `DialogTrigger` (`onOpen`; the place brings look and 44 px)                                                                                                     | a raw `<button>` with `aria-haspopup`       |
| The head of a dialog that is searched as a whole       | `DialogSearchHead` with `DialogSearchField`                                                                                                                     | an own header with a raw search input       |
| A framed line that folds a part on a narrow window     | `DisclosureButton` with `look="bar"`                                                                                                                            | a raw `<button>` with `aria-expanded`       |
| Show or hide the sidebar, the drawer or a group        | `NavToggle` (`label`, `expanded`, `controls`, `dialog`; the place brings look and 44 px)                                                                        | a raw `<button>` with `aria-expanded`       |
| Actions on a right click or long press                 | `ContextMenu` with `useContextMenu` / `useRowContextMenu`                                                                                                       | an own `onContextMenu`                      |
| A menu's entries                                       | `MenuEntry` (`action`, `radio`, `checkbox`, `link`, `separator`) through `MenuEntries`                                                                          | hand-built `menu__item` rows                |

`RowButton layout="entry"` is one entry of a list in a popover (a property to filter by, a time
source): the name at the start, cut with an ellipsis where it is too long, a quieter fact at the end
(`detail`), `pressed` for the chosen one. A `MenuItem` with children draws content of its own
instead of a label with its icon slot (`current` marks a step of a history): text, icons and spans
only, nothing that takes focus or a click of its own.

### Choices and input

| Need                                                                                | Use                                                                                                                                 | Not                                                          |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| A labelled field with help and error                                                | `Field` around `Input`, `Textarea`, `NativeSelect` or `Select`; `TextField` for the plain case                                      | a raw `<input>` with a local label                           |
| A text of any length in a field                                                     | `Textarea` with `autoGrow` (`minRows`, `maxRows`)                                                                                   | a fixed height with a grip                                   |
| Writing a message to send                                                           | `Composer` (`controls`, `note`, `disabledReason`; Send is Stop while `busy`)                                                        | a `Textarea` with a button beside it                         |
| A link at the end of a field's label ("Forgot password?")                           | `labelEnd` of the `Field`                                                                                                           | a label row in a local class                                 |
| An input with one small action inside it (show the password, clear)                 | `InputWithButton` (`pressed` for on and off)                                                                                        | a button placed over an `Input` by hand                      |
| An input that is part of another control in a field (the search of a list)          | `Input` with `standalone` and its own `aria-label`                                                                                  | a raw `<input>` to keep out of the field's id                |
| A field of several controls (label rows, a list of choices)                         | `FieldGroup` (legend, hint and error for the group)                                                                                 | a local fieldset with `field__label` written by hand         |
| A hint or error line for a control a field cannot wrap                              | `FieldHint`, `FieldError`                                                                                                           | `<p className="field__error">` by hand                       |
| The name of a group with a layout of its own (rows of a list, wrapping check boxes) | `FieldLabel` (a `legend`, or a `span` for `aria-labelledby`)                                                                        | `<legend className="field__label">`                          |
| Fields under each other                                                             | `Form` (`onSubmit` sends on Enter; without it a plain box), `FormActions` for its buttons                                           | `<form className="form">`                                    |
| A second control in one field                                                       | `FieldPart` in the `Field` (its own id and name)                                                                                    | an `aria-label` and an id by hand                            |
| One of a few choices in words, in a form                                            | `RadioGroup` with `Radio`s (`description`, `detail`; `layout="row"`)                                                                | raw radio inputs in a local fieldset                         |
| A choice from a list                                                                | `Select` (searchable, kit popup) or `NativeSelect` (long, plain lists)                                                              | `<select>`                                                   |
| On or off, applies at once                                                          | `Switch`                                                                                                                            | a checkbox styled as a switch                                |
| On or off in a form, or several of a list                                           | `Checkbox` (`description`, `error`)                                                                                                 | a raw checkbox                                               |
| One of two to five values, applies at once                                          | `SegmentedControl` (`size="small"` in toolbars; `name` on a part that is only an icon); also for a filter of one view, never `Tabs` | buttons with `aria-pressed` in a local group                 |
| One setting that applies at once                                                    | `SettingRow` (label, help, `state`, `error`, `width`, `layout="stacked"`) in a `SettingCard`; `SettingRows` in a dialog or tab      | a local row with a control at its end, a badge for its state |
| Settings that depend on each other, kept with one Save                              | `FormCard` (`headerEnd`, `result`, `actions`) around `Field`s, `Checkbox`es, `RadioGroup`s; pairs in a `FieldRow`                   | rows as for settings that apply at once                      |
| Values that only kalzit.toml or the environment sets                                | `FileValuesCard`, last on the page                                                                                                  | a disabled control with a lock, a badge "locked"             |
| Several values out of a list                                                        | `MultiSelect` (summary, checkboxes, search; `appearance="inline"` in a box that has the frame)                                      | a hand-built menu of checkboxes                              |
| A filter that is more than one choice (a time range, the filters used least)        | `FilterPopover` in the `ListToolbar` (`value` in the frame; in the sheet on a phone)                                                | a second row of filter fields                                |
| Several values with marks or a limit                                                | `MultiSelect`: `leading`, `detail`, `disabledReason` per entry; `max`, `maxHint`, `soleAsText`                                      | an own list of checkboxes                                    |
| A choice from a list the server hands out in pages                                  | `PagedSelect` (loading, error with Retry, "Show more"; `label` in the frame above a list)                                           | a `Select` with a button next to it                          |
| One color out of a few                                                              | `SwatchGroup` (`hideLabel`; `action` for an "Own color…" button that opens a dialog)                                                | radio inputs and labels by hand                              |
| Any color                                                                           | `ColorInput` (picker and hex field)                                                                                                 | `<input type="color">`                                       |
| A day picked from a month                                                           | `Calendar` (`min`, `max`; one day or a range) in a `Popover`, or in the flow of a dialog                                            | `<input type="date">`, whose look differs per browser        |
| A file, from a button in a row or form                                              | `FileButton`                                                                                                                        | a hidden file input and a button                             |
| A file, dropped or chosen                                                           | `FileDrop` (`size="large"`, `tile`)                                                                                                 | a local drop area                                            |
| The round part of a picture that is kept                                            | `PictureCrop`, `CropPreview` (the part as an avatar shows it)                                                                       | a picture under a mask of its own                            |
| A search with its list of hits (a step, an analysis, a setting)                     | `useCombobox` with `ComboboxField`, `ComboboxList` (`ComboboxPopup` for one over the page)                                          | an input with an own `role="listbox"`                        |
| Several out of a searched list, each with a line about it                           | the same with `multiple` on the `ComboboxList` and `chosen` on the entries                                                          | a list of check boxes under a search                         |
| A value that can be chosen among several (a filter, a suggestion)                   | `Tag` with `selected` and `onToggle`                                                                                                | a local chip class                                           |
| Several free values in one field (names, addresses)                                 | `TagInput` in a `Field` (`suggestions`, `separators`, `busy`, `readOnly`)                                                           | chips and an input in a local frame                          |
| The filters that apply, each changed in a popup                                     | `FilterChips`, `FilterChip`, `FilterChipPart`; the popup is a `Popover` (`initialFocus`)                                            | a local chip with buttons in it                              |
| A value that can be taken away (a label, a filter)                                  | `Tag` with `onRemove` and `removeLabel`                                                                                             | a chip with its own close button                             |

### Showing state and facts

| Need                                              | Use                                                                                                                                                                                                                                                                                                                                                       | Not                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| A short word or count                             | `Badge` (`neutral`, `quiet`, `outlined`; `danger` and `warning` only for a problem state, always with its word)                                                                                                                                                                                                                                           | a local `*-badge` class                      |
| A value that belongs to something (`region = eu`) | `Tag` (`mono` for code and labels)                                                                                                                                                                                                                                                                                                                        | a local chip                                 |
| A message in the page                             | `Notice` (`info`, `success`, `warning`, `danger`); `strip` edge to edge                                                                                                                                                                                                                                                                                   | a colored box                                |
| An error that belongs to no field                 | `FormAlert`                                                                                                                                                                                                                                                                                                                                               | a red paragraph                              |
| A quiet hint under a control                      | `Hint`                                                                                                                                                                                                                                                                                                                                                    | muted text in a local class                  |
| A number of a summary                             | `FigureTile` in `FigureTiles` (`onPress`, `pressed` to filter; `pairs` for four; `line`, one row on phones); none on an empty page                                                                                                                                                                                                                        | a local tile                                 |
| Progress                                          | `Progress`                                                                                                                                                                                                                                                                                                                                                | a local bar                                  |
| What was done, step by step                       | `StepList` with `Step`s (`status`, `meta`, details that fold open; `live` to announce them)                                                                                                                                                                                                                                                               | a list with icons by hand                    |
| Facts as terms and values                         | `FactList` (`columns="stacked"`, `size`)                                                                                                                                                                                                                                                                                                                  | a `<dl>` with local classes                  |
| Loading                                           | `Skeleton`                                                                                                                                                                                                                                                                                                                                                | a spinner of its own                         |
| A table, chart or graph in running text           | `ResultFrame` (`label`, `views`, `onEnlarge`, `note`, `height`, `state`, `variant="pane"` beside it)                                                                                                                                                                                                                                                      | a `Card` with its own head                   |
| The type of a data source                         | `SourceMark` (`label` where it stands alone)                                                                                                                                                                                                                                                                                                              | a logo or letters by hand                    |
| Nothing here yet                                  | `EmptyState` with its one action, as wide as the list it stands in for, its text at the left edge (`steps`: the way to the first entry, beside the text where there is room; `compact` in a box among others, such as a panel); in a `Card` it has no ground of its own (the card is the box), and a list that is only empty may say so in one quiet line | a lone sentence                              |
| Keys                                              | `Kbd`                                                                                                                                                                                                                                                                                                                                                     | `<kbd>` with a local class                   |
| Running text, above all from a model              | `Prose` (`text` as Markdown, never HTML; `streaming`, `muted`, `announce="sentences"`)                                                                                                                                                                                                                                                                    | a renderer of its own                        |
| Code or a query to read                           | `CodeBlock` (`caption`, `copyLabel`, `maxLines`, `wrap`); `QueryPreview` in a dialog that saves it                                                                                                                                                                                                                                                        | a local `<pre>`                              |
| A person                                          | `Avatar`                                                                                                                                                                                                                                                                                                                                                  | initials or a picture in a circle of its own |
| Who is here now, side by side                     | `AvatarRow` (`people`, `shown`, `onOpen` opens the list of everyone)                                                                                                                                                                                                                                                                                      | overlapping avatars of its own               |

### Structure

| Need                                                                    | Use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Not                                                                          |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| A page whose name stands in the top bar already                         | `Page` with `titleHidden` (the h1 for screen readers only); a state of the page as `mark` on its crumb                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | a hidden h1 by hand                                                          |
| A page with title and actions                                           | `Page` (`width="full"` for lists and tiles: header, toolbar and content share one left and one right edge, nothing is centred; `help`: a `HandbookLink` at the end of the lead; `action`: the one main action; `menu`: the rest behind "..."; `back`: a `BackLink` to the page above), `PageActions`, `Breadcrumbs`; `PageHeader` in a frame of its own (`PageFrameContext`: the frame names the page and places its actions). The way back to the page above is a `BackLink` over the title; a tool's own bar (the panel editor) has no title, so there it is a button | an own header row, a handbook button, a back button                          |
| A section with its own action                                           | `Card` (header with the action, `description` under the title), `CardGrid`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | a bare row under the title                                                   |
| A row of controls that has to stay one line                             | `Toolbar` with `ToolbarGroup`s of `ToolbarItem`s (`fold` and `menuEntry` into "More", `shortFrom` for a shorter word), `ToolbarDivider`                                                                                                                                                                                                                                                                                                                                                                                                                                 | container queries and hidden copies per screen                               |
| An editor with its switch, actions, options and help                    | `EditorFrame` (`head`, `headEnd`, `assist`, `fields`, `error`, `foot`, `status`, `help`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | a frame, a hint and a help line per editor                                   |
| A page of running text                                                  | `Page` with `width="reading"` (`footer` stays at the lower edge, `aside` beside it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | a centred column by hand                                                     |
| A list of things                                                        | `List` and `Row` (`entry` for a record that opens: two lines on a phone; `more` for what the row unfolds underneath), under a `ListToolbar` (`ListSearch`, `size="small"` for a search in a bar above a result; `filters` behind one button on a phone, `tabs` with counts for several lists, `result` for the number of entries, `actions`), `Pagination`; over the whole width `columns` in a `ListArea`, every row with the same facts in the same order, `null` for one it does not have and `wide` for an address                                                  | `<ul>` with local rows, labelled filter fields, a select that swaps the list |
| Rows and columns                                                        | `Table` and its parts (sortable, compact, stacked on phones); over the whole width `shared` in a `TableScroll`: `TableHeader` with `share="name"` for two shares, `numeric` for numbers, `step={2}` from 1500 px and `step={3}` from 2600 px of the list on, `ListStep` for what then moves out of another cell. Only values the list already has and this person may see                                                                                                                                                                                               | `<table>` with local classes                                                 |
| The head of a column that sorts                                         | `TableHeader` with `sort`; `SortButton` only in a table the kit does not draw (measured rows, a chart's legend)                                                                                                                                                                                                                                                                                                                                                                                                                                                         | a button with an arrow by hand                                               |
| An entry of a legend apart from its chart                               | `LegendKey` (`shown` hides and shows, `onClick` alone selects, neither explains)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | a button with a swatch by hand                                               |
| A number judged by what it does (a size, a point in time)               | `Slider` (`valueText` for a value in words)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `<input type="range">`                                                       |
| A part of a range, both ends judged by the data over them               | `RangeSlider`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | two `<input type="range">` over each other                                   |
| The point of a picture that stays visible when it is cropped            | `FocusPointField`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | an image with a click handler                                                |
| A whole number typed or moved by one                                    | `NumberStepper`; `NumberInput` where it is only typed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | an input between two buttons by hand                                         |
| Two to four ways to go on, a sentence each                              | `ChoiceCard` in a `RadioGroup` (`mark` for an icon, `onConfirm` for a double click)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | buttons with `role="radio"`                                                  |
| A choice judged by its look (a theme)                                   | `PictureTile` in a `RadioGroup`, whose `columns` lays them out (`unavailable` with its reason as `hint` and an `action` that helps, `badge`, `layout="row"`)                                                                                                                                                                                                                                                                                                                                                                                                            | a radio in a label with a picture                                            |
| Actions as tiles, icon over name                                        | `ActionTile`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | a tile button by hand                                                        |
| A row of a list that is a button as a whole                             | `RowButton` (`pressed`, `icon`, `layout="stack"` for several lines, `entry` in a popover, `tone="danger"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                              | a full-width button by hand                                                  |
| A badge that opens what it stands for                                   | `BadgeButton` (`target` for where it stands, `bare` for a calm note in a header)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | a pill button by hand                                                        |
| The line that opens a part laid out elsewhere (a grid, rows of a table) | `DisclosureButton`; where the part unfolds right below, in one block, `Disclosure` or `DisclosureSection`                                                                                                                                                                                                                                                                                                                                                                                                                                                               | a button with a chevron by hand                                              |
| The chevron of a tree's row (a tree grid, rows of a fixed height)       | `TreeToggle`, and `TreeLeaf` in a row with nothing under it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | a button with a chevron by hand                                              |
| The place where the next one would stand                                | `AddPlace` (`size="area"` at the end of a canvas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | a dashed button by hand                                                      |
| One of a few ways to go on after something is done                      | `NextStepButton`; `NextStepContent` in a `Link` with `nextStepClass`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | a button with an icon and two lines by hand                                  |
| Views of one thing                                                      | `Tabs` and `TabPanel` (`count` for a number, `disabled` for a tab not available now, `size="small"` in panes, `appearance="frame"` for one frame across a page); only for views of a page, a value or a filter is a `SegmentedControl`                                                                                                                                                                                                                                                                                                                                  | an own `role="tablist"`                                                      |
| Pages of one area as tabs                                               | `TabLinks` (links with their own address, the current page marked)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | a `<nav>` of links with `tabs__tab` written by hand                          |
| More that is folded away                                                | `Disclosure`; `DisclosureSection` for a part of a form under a heading, with a summary while closed (`size="small"` in a pane, `"dense"` with `summaryStays` in the panel sheet)                                                                                                                                                                                                                                                                                                                                                                                        | `<details>` or a hand-made `aria-expanded`                                   |
| A line that unfolds                                                     | `Disclosure` with `variant="line"` (`meta`, `warning`, `status="running"`, `open`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | a text button and a hidden box                                               |
| Two resizable parts                                                     | `Splitter`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | a local drag handle                                                          |
| Text that may be long                                                   | `CutText`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `text-overflow` in a local class                                             |

### Layers

| Need                                                  | Use                                                                                                                                                                | Not                                          |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| A question before something that cannot be undone     | `ConfirmDialog` (focus starts on Cancel; `alert` for what is final)                                                                                                | a `Dialog` with its own buttons              |
| A form in a dialog                                    | `FormDialog` (fields, Cancel, one submit with the action's word; `busy`, `error`, `danger`)                                                                        | a `Dialog` with a hand-built form and footer |
| A dialog of its own (a workspace, steps)              | `Dialog` (`size`, `footer`, `onSubmit`, `initialFocus`)                                                                                                            | `role="dialog"` on a `div`                   |
| Details beside the page (a sheet)                     | `Drawer` (`edge="bottom"`: a sheet from below, for a result on a phone)                                                                                            | a fixed panel of its own                     |
| Details that stay beside the page                     | `Drawer` with `docked` and `onDock` (`headerEnd`, `footer`)                                                                                                        | a column of its own                          |
| One action over the text it belongs to                | `FloatingAction` in the footer of a reading `Page` (`focusAfter`)                                                                                                  | a fixed button of its own                    |
| Facts or a few controls next to a button              | `Popover` (`align`, `size`, `initialFocus`; `hideTitle` where the button already names it; `sheet` for a tall one on a phone, `detached` where the place clips it) | a local popup                                |
| Facts that open while the pointer rests on a button   | `Popover` with `takesFocus={false}` until the button is pressed, `detached`, `closesOnMove`                                                                        | a box that takes the focus away on hover     |
| A control's name on hover and focus                   | `IconButton`'s tooltip, or `WithTooltip` around a control                                                                                                          | `title` alone                                |
| A text of a few lines about something (a description) | `Toggletip`                                                                                                                                                        | an own `role="tooltip"`                      |
| A note that something happened                        | `showToast` / `showErrorToast` (`lib/toasts`)                                                                                                                      | a banner of its own                          |

`FloatingTooltip` is the placement engine for tooltips and chart readouts; screens do not use it
directly except for chart overlays (the time series tooltip).

## Keyboard and screen readers

Each component brings its keyboard handling; a screen adds none of its own.

- **Composer**: Enter sends, Shift+Enter starts a new line, a word an input method is composing
  gets both keys; Escape in the field stops a running answer (an open layer takes Escape first).
  Send and Stop are one button, so the focus stays on it; blocked, it says why. `compact` is one
  line until the field has the focus or a text, then its buttons are there and stay.
- **IconButton** with `disabledReason`: stays in the tab order, reads the reason, does nothing.
- **Disclosure**, `variant="line"`: a button with `aria-expanded`, named by the whole sentence with
  its facts; closed content stays in the page and the browser's search opens it. For a sentence in
  running text that unfolds right below itself. The line that opens a part laid out elsewhere (a
  grid, rows of a table) is a `DisclosureButton`.
- **StepList**: each step says its state in a word; `live` only where the page does not announce the
  steps itself.
- **Dialogs, drawers**: focus moves in on open (the first field, or `data-autofocus`), Tab stays
  inside, Escape closes only the topmost layer, focus returns to the opener. Escape and Back keep
  typed input in a dialog and say so; Cancel discards it.
- **Popover**: a non-modal dialog; focus to its heading (or `initialFocus`); Escape returns focus to
  the button, a click outside or Tab out closes it. `detached`: Tab past either end closes it and
  goes back to the button. `takesFocus={false}`: the focus stays, and Escape closes it all the same.
  `returnsToOpener`: the focus goes back to the control it was opened from, not always the button.
- **Drawer** with `docked`: not modal, so Tab goes through it and Escape leaves it open; its pin
  keeps the focus when the drawer changes place. On a phone it is closed until a person opens it
  (`open`), and then modal. `onClose` says which one was closed: `column` clears `docked`, `modal`
  only `open`, so closing it on a phone does not unpin it. `headerBelow` stays while the body
  scrolls.
- **FloatingAction**: when it leaves with a keyboard's focus on it, the focus goes to `focusAfter`.
- **Menus** (`ToolbarMenu`, `ContextMenu`): arrow keys, Home and End move, typing jumps, Escape and
  Tab close, focus returns to the button after a choice.
- **MenuTrigger**: a click opens and closes; Arrow down and Arrow up open on the first and the last
  item; in the menu the keys of every menu. A menu drawn elsewhere in the page also takes
  `useFloatingMenu`, so Tab comes back to the button.
- **NavToggle**: a button with `aria-expanded`.
- **Toolbar**: a named group (`role="group"`, not `toolbar`): every control keeps its own tab stop
  and its own keys. When the focused control folds, the focus goes to "More", and back out.
- **SplitButton**: two tab stops, each with its name; the second opens a menu.
- **Tabs**: one tab stop (roving tabindex); arrow keys, Home and End move and choose, passing over
  disabled tabs.
  On a phone, where they do not fit, they are a select; `showCounts` names the other tabs' counts
  under it, for counts one should know without opening the list.
- **Row**: give several short facts as `facts`, not as one joined `meta`: a line then breaks only
  between two of them, and `strong` marks the one not to miss. An `entry` on a phone shows one
  line of them, so the ones that matter come first.
- **SegmentedControl**: a `radiogroup` with one tab stop; arrow keys move and choose. A part with a `name` shows it as the kit tooltip on hover and keyboard focus.
- **MultiSelect**: a button with a menu of check boxes; the arrow keys move, Space or Enter toggles
  and the menu stays open, Escape or Tab closes it. A long list has a search with the focus on
  opening, and what it finds is announced. On a phone a long list is a sheet from below.
  An entry that cannot be chosen stays in the arrow-key order with its reason; reaching `max` is
  announced.
- **PagedSelect**: a `Select`; the focus goes to it when "Show more" or "Try again" goes away, and
  the number of loaded entries is announced. Give `valueLabel` for a value that may stand on a
  later page.
- **RadioGroup**: one tab stop; the arrow keys move and choose, also past other controls between
  the radios.
- **Combobox**: one tab stop, the field (`clearable`: a second, the button that empties it); the arrow keys move through the list and around its ends,
  Enter chooses, Escape does what `onEscape` says. Where the list shows what is chosen
  (`selected`), the arrow keys choose at once and pass over disabled entries; elsewhere a disabled
  entry is read out with its reason. `start` says where the mark stands first, `waiting` holds Enter
  back while the entries belong to the search before, and the field's `status` reads out the count.
  With `multiple` the chosen entries are announced as selected and choosing one again takes it out.
  A command palette is `ComboboxField look="line" type="text"` over
  `ComboboxList layout="commands"`; with `holds: "place"` a mark whose entry is gone stays on its
  position, and typing calls `rest()`.
- **ListSearch**: two tab stops while something is typed, the field and the button that empties it; the
  focus goes back to the field.
- **InputWithButton**: two tab stops, the input and then its button; the button's name stays the
  same, `aria-pressed` says whether it is on.
- **SkipLink**: the first tab stop, out of sight until it has the focus; Enter moves the focus to
  its `target`.
- **Slider**: the system's: the arrow keys move by a step, Page Up and Page Down further, Home and
  End to the limits; `valueText` is read instead of the number.
- **PictureCrop**: one tab stop; the arrow keys move the part, with Shift further, Page Up and Page Down make
  the picture larger and smaller. `describedBy` names the text that says so.
- **AvatarRow**: a named group; every avatar and "+n" is a tab stop that opens the same list, and its
  name says who it is and what they do. Nothing in it is read out when someone comes or goes.
- **FocusPointField**: the arrow keys move the point by 5 percent; the number fields take any whole one.
- **RangeSlider**: two tab stops, each with the keys of a `Slider`; each handle stops at the other.
- **NumberStepper**, **NumberInput**: typing and the arrow keys change only the text; it counts on
  Enter or on leaving the field. Enter does not send the form around it. The two buttons move by
  one at once and keep the focus at a limit (`aria-disabled`).
- **useNumberText**: a number `Input` whose number counts while it is typed, for an option with a
  live preview. The text stays until the field is left or Enter is pressed; outside the limits the
  nearest allowed number counts and `note` says them (give it to the field as its `hint`), `said`
  the same for a polite live region. `settleNumberDrafts()` takes what is typed before a shortcut
  saves.
- **Input** of type number: the wheel scrolls the page and never changes the number.
- **ValueButton**, **LegendKey**: buttons; `pressed` and `shown` are announced as pressed.
- **ChoiceCard**, **PictureTile**: radios of their `RadioGroup`; a double click on a card confirms
  only with `onConfirm`, which the dialog's main button does for the keyboard. An `unavailable`
  tile is `aria-disabled`: reached, its reason read, but not chosen; its `action` is a button of its
  own after it.
- **RowButton**, **BadgeButton**, **AddPlace**, **NextStepButton**: buttons.
- **TreeToggle**: no tab stop; the row it stands in has the focus, and the tree opens and closes it
  with the arrow keys.
- **DisclosureButton**: a button with `aria-expanded`, for a part laid out elsewhere (a grid, rows
  of a table).
- **Form**: Enter in a field sends it, only with `onSubmit`. Give `onSubmit` from the start or
  never: when it comes or goes the fields are built anew and lose what was typed.
- **Calendar**: a `grid` of buttons with one tab stop. The arrow keys move by a day or a week, Page Up
  and Page Down by a month and with Shift by a year, Home and End to the ends of the week; Enter or
  Space picks. Each day is read out with its weekday and whole date, today and the chosen days as
  such; nothing moves past `min` and `max`.
- **SwatchGroup**: radio buttons, one tab stop; the arrow keys move and choose. **ColorInput**: the
  browser's picker, then the hex field; its line is announced politely.
- **FileDrop**: a file input, so Enter and Space open the picker; `busy` keeps the focus on it.
- **Prose** with `announce="sentences"`: a polite live region gets each finished sentence of a text
  that arrives, never a token, and no code; text that stood there from the start is not read out.
- **Prose**: code and tables in an answer are named tab stops while they are wider than the text.
- **CodeBlock**: a tab stop only while it scrolls; the button for the rest says whether it is open.
- **Tag**: a selectable tag is a toggle button (`aria-pressed`), one with `onPress` a plain button;
  a removable tag has a named remove button.
- **TagInput**: Enter adds, also each line of a pasted list and, with `separators`, each part
  between them; Backspace in the empty input takes the last tag away; every tag's remove button is a
  tab stop. With `busy` it waits for the running save; a list pasted meanwhile is added when the
  save ends. Values a place does not take go back into `value` as a list, so each stays one value.
  After a removal the focus goes to the next one, at last to the input.
- **FilterChips**: every part and every remove button is a tab stop; after a removal the focus goes
  to the next chip, at last to `afterLast`.
- **Toggletip**: the text is the button's description at all times; it shows on hover and focus,
  stays open after a press, and closes on the next press, Escape or blur.

## Adding a component

1. Check this page and the gallery first: most needs are a variant of an existing component. A
   new variant beats a new component.
2. Take the look from the newest approved board in `docs/design/blueprint/` that draws it. A new
   look needs a board first.
3. Write `Name.tsx` and `name.css` here. The sheet wraps its rules in `@layer kit.parts` (or
   `kit.composed` for a component built from others), uses tokens only, and has a
   `forced-colors` block when a fill carries meaning. The component imports only from the kit,
   `i18n`, `lib` and `shortcuts` (D11).
4. Register it: the sheet in `KIT_SHEETS` (`kit.test.ts`), the module in `KIT_MODULES`
   (`kitScan.ts`) if it writes kit classes, and its root classes in `KIT_ROOTS`
   (`test/cssCascade.ts`) if it takes a `className`.
5. Test it with Vitest next to it (`Name.test.tsx`): roles and names, every state, the keyboard,
   focus in and out.
6. Show it in the kit gallery in every state (hover and focus are taken by the visual
   comparison), and add it to the tables above. Every exported component must appear in the
   gallery: `src/kitGallery/gallery.test.tsx` names any that is missing. The only exceptions are
   on the shared `INTERNAL` list (`kitInternal.json`), each with a reason. New cases go into a new
   group, so the pictures of the existing groups stay as they are.
7. Give it its page on ui.kalzit.dev (`site/ui`, its README says how): a page per component file
   with a live example, in English and German. Every exported component must stand on a page:
   `site/ui/tests/coverage.test.ts` names any that is missing, with the same `INTERNAL` list.
8. Run `npm run typecheck`, `npm run check`, `npx vitest run --maxWorkers=2 src/components
   src/styles`, and the kit gallery's e2e and visual specs.
