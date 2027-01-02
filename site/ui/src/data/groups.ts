/**
 * The groups of the component pages, in the order of the kit gallery (#639; board UiSite, frame
 * 1). One entry per component file of ui/src/components; the gallery's group "Variants and parts"
 * is not here, its cases stand on the page of their component. tests/coverage.test.ts checks that
 * every component file is in exactly one group.
 */
export interface Group {
  id: string;
  title: { en: string; de: string };
  /** Component files without `.tsx`, in the order of the navigation. */
  files: readonly string[];
}

export const GROUPS: readonly Group[] = [
  {
    id: "buttons",
    title: { en: "Buttons and links", de: "Schaltflächen und Links" },
    files: [
      "Button",
      "IconButton",
      "ToolbarMenu",
      "SplitButton",
      "FileButton",
      "DialogTrigger",
      "ValueButton",
      "ActionTile",
      "AddPlace",
      "NextStep",
      "FloatingAction",
    ],
  },
  {
    id: "fields",
    title: { en: "Fields", de: "Felder" },
    files: [
      "Field",
      "TextField",
      "Select",
      "InputWithButton",
      "NumberStepper",
      "Slider",
      "RangeSlider",
      "FocusPointField",
      "TagInput",
      "ColorInput",
      "FileDrop",
      "PictureCrop",
      "Calendar",
      "Composer",
      "EditorFrame",
      "Hint",
      "FormAlert",
      "Form",
      "FormCard",
      "SettingRow",
      "FileValuesCard",
    ],
  },
  {
    id: "choices",
    title: { en: "Choices", de: "Auswahl" },
    files: [
      "Checkbox",
      "Switch",
      "Radio",
      "ChoiceCard",
      "SegmentedControl",
      "SwatchGroup",
      "MultiSelect",
      "PagedSelect",
      "Combobox",
      "Tag",
      "FilterChip",
      "FilterPopover",
    ],
  },
  {
    id: "menus",
    title: { en: "Menus", de: "Menüs" },
    files: ["Menu", "MenuAnchor", "ContextMenu", "MenuSheet"],
  },
  {
    id: "navigation",
    title: { en: "Navigation", de: "Navigation" },
    files: ["Tabs", "Breadcrumbs", "BackLink", "Pagination", "NavToggle", "SkipLink"],
  },
  {
    id: "overlays",
    title: { en: "Overlays", de: "Überlagerungen" },
    files: [
      "Dialog",
      "DialogSearchHead",
      "Drawer",
      "Popover",
      "Toggletip",
      "FloatingTooltip",
      "Toaster",
    ],
  },
  {
    id: "feedback",
    title: { en: "Feedback and status", de: "Rückmeldung und Status" },
    files: ["Notice", "Badge", "StatusDot", "Progress", "Skeleton", "EmptyState"],
  },
  {
    id: "data",
    title: { en: "Data and lists", de: "Daten und Listen" },
    files: [
      "Table",
      "SortButton",
      "TreeToggle",
      "List",
      "ListArea",
      "FitList",
      "RowButton",
      "ListToolbar",
      "FigureTile",
      "FactList",
      "StepList",
      "StateStrip",
      "ResultFrame",
      "QueryPreview",
      "LegendKey",
      "SourceMark",
    ],
  },
  {
    id: "details",
    title: { en: "Details", de: "Details" },
    files: ["Avatar", "AvatarRow", "Kbd", "CutText", "Disclosure", "Prose", "CodeBlock", "Icon"],
  },
  {
    id: "layout",
    title: { en: "Page and layout", de: "Seite und Aufteilung" },
    files: [
      "Page",
      "PageHeader",
      "Card",
      "StartBlock",
      "BlockGrid",
      "Toolbar",
      "SaveBar",
      "Splitter",
    ],
  },
];

/** The address part of a component file's page: `Button` → `button`, `IconButton` → `icon-button`. */
export function slugOf(file: string): string {
  return file.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}
