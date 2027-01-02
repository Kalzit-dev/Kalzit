import { type RefObject, useId, useRef, useState } from "react";
import { ActionTile } from "../../components/ActionTile";
import { Button } from "../../components/Button";
import { Icon, type IconName } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { ListSearch } from "../../components/ListToolbar";
import { Popover } from "../../components/Popover";
import { RowButton } from "../../components/RowButton";
import { type MessageKey, useI18n } from "../../i18n/i18n";
import { getPanel } from "../../panels/registry";
import { Keys } from "../../shortcuts/Keys";
import { type ShortcutId, shortcutProps } from "../../shortcuts/registry";
import { useCopiedPanel } from "./panelShortcuts";
import "./toolbar.css";

/** The visualizations the Add popover offers as tiles, each with its icon. */
const TILES: readonly { type: string; icon: IconName }[] = [
  { type: "timeseries", icon: "activity" },
  { type: "bar", icon: "barChart" },
  { type: "stat", icon: "stat" },
  { type: "table", icon: "table" },
  { type: "gauge", icon: "gauge" },
  { type: "piechart", icon: "pie" },
  { type: "network", icon: "network" },
  { type: "documents", icon: "code" },
];

/** What the Add popover can start; the page decides what each does. */
export interface AddActions {
  /** A new panel, of a type when one was chosen. */
  addPanel: (type?: string) => void;
  addRow: () => void;
  addLibraryPanel: () => void;
  /** Adds the copied panel (Ctrl+V). */
  pastePanel: () => void;
  /** The dashboard's settings, where variables, annotations and links are added. */
  settings: () => void;
}

/**
 * "Add" in the toolbar while editing: a button that opens a popover of visualizations as tiles,
 * then rows and text, library panels, and the variables, annotations and links of the
 * dashboard's settings. The add button at the end of the canvas opens it too (`openRequest`),
 * with focus in its search.
 */
export function AddButton({
  orgId,
  actions,
  openRequest = 0,
  short = false,
}: {
  /** The organization, whose copied panel the popover offers to paste. */
  orgId: string;
  actions: AddActions;
  /** Counts requests to open the popover from elsewhere on the page. */
  openRequest?: number;
  /** The icon alone, where the row is narrow; the word is its name and its tooltip then. */
  short?: boolean;
}) {
  const { t } = useI18n();
  const popoverId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(openRequest);
  if (openRequest !== seen) {
    setSeen(openRequest);
    setOpen(true);
  }

  const toggle = {
    ref: buttonRef,
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    "aria-controls": open ? popoverId : undefined,
    onClick: () => setOpen((current) => !current),
  } as const;

  return (
    <>
      {short ? (
        <IconButton framed icon="plus" label={t("toolbar.add")} {...toggle} />
      ) : (
        <Button variant="secondary" icon="plus" iconEnd="chevronDown" {...toggle}>
          {t("toolbar.add")}
        </Button>
      )}
      {open ? (
        <AddPopover
          id={popoverId}
          anchor={buttonRef}
          orgId={orgId}
          actions={actions}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

interface AddEntry {
  key: string;
  icon: IconName;
  label: string;
  hint: string;
  /** The registry's shortcut that does the same, shown beside the entry. */
  shortcut?: ShortcutId;
  onSelect: () => void;
}

/**
 * The popover under the Add button, at the end of the page so a toolbar that wraps never clips
 * it. The search narrows every group.
 */
function AddPopover({
  id,
  anchor,
  orgId,
  actions,
  onClose,
}: {
  id: string;
  anchor: RefObject<HTMLButtonElement | null>;
  orgId: string;
  actions: AddActions;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const searchId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const copied = useCopiedPanel(orgId);
  const [query, setQuery] = useState("");
  // On a touch screen the focus in the search would open the soft keyboard.
  const [touch] = useState(() => window.matchMedia?.("(pointer: coarse)").matches === true);

  const needle = query.trim().toLowerCase();
  const matches = (text: string) => needle === "" || text.toLowerCase().includes(needle);
  // Closing gives the focus back to where the popover opened from: an action that stays on the
  // page (a new row) leaves it there, and one that opens a dialog moves it on from there.
  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  const tiles = TILES.flatMap((tile) => {
    const plugin = getPanel(tile.type);
    return plugin === undefined ? [] : [{ ...tile, label: t(plugin.name) }];
  }).filter((tile) => matches(tile.label));
  const all: { key: string; title: MessageKey; entries: AddEntry[] }[] = [
    {
      key: "structure",
      title: "toolbar.add.structure",
      entries: [
        {
          key: "row",
          icon: "rows",
          label: t("toolbar.add.row"),
          hint: t("toolbar.add.rowHint"),
          onSelect: actions.addRow,
        },
        {
          key: "text",
          icon: "text",
          label: t("toolbar.add.text"),
          hint: t("toolbar.add.textHint"),
          onSelect: () => actions.addPanel("text"),
        },
      ],
    },
    {
      key: "reuse",
      title: "toolbar.add.reuse",
      entries: [
        {
          key: "library",
          icon: "library",
          label: t("toolbar.add.library"),
          hint: t("toolbar.add.libraryHint"),
          onSelect: actions.addLibraryPanel,
        },
        ...(copied === null
          ? []
          : [
              {
                key: "paste",
                icon: "paste" as const,
                label: t("toolbar.add.paste"),
                hint: t("toolbar.add.pasteHint", {
                  title:
                    copied.panel.title === "" ? t("dashboards.panel.untitled") : copied.panel.title,
                }),
                shortcut: "panel.paste" as const,
                onSelect: actions.pastePanel,
              },
            ]),
      ],
    },
    {
      key: "dashboard",
      title: "toolbar.add.dashboard",
      entries: [
        {
          key: "variable",
          icon: "filter",
          label: t("toolbar.add.variable"),
          hint: t("toolbar.add.variableHint"),
          onSelect: actions.settings,
        },
        {
          key: "annotations",
          icon: "flag",
          label: t("toolbar.add.annotations"),
          hint: t("toolbar.add.annotationsHint"),
          onSelect: actions.settings,
        },
        {
          key: "link",
          icon: "link",
          label: t("toolbar.add.link"),
          hint: t("toolbar.add.linkHint"),
          onSelect: actions.settings,
        },
      ],
    },
  ];
  const groups = all
    .map((group) => ({
      ...group,
      entries: group.entries.filter((e) => matches(`${e.label} ${e.hint}`)),
    }))
    .filter((group) => group.entries.length > 0);

  return (
    <Popover
      open
      id={id}
      onClose={onClose}
      anchorRef={anchor}
      title={t("toolbar.add")}
      hideTitle
      size="wide"
      detached
      returnsToOpener
      initialFocus={touch ? undefined : searchRef}
    >
      <div className="dash-add">
        <ListSearch
          ref={searchRef}
          id={searchId}
          label={t("toolbar.add.search")}
          value={query}
          onChange={setQuery}
          autoComplete="off"
        />
        {tiles.length === 0 ? null : (
          <>
            <p className="dash-add__heading">{t("toolbar.add.visualization")}</p>
            <div className="dash-add__tiles">
              {tiles.map((tile) => (
                <ActionTile
                  key={tile.type}
                  icon={tile.icon}
                  label={tile.label}
                  onClick={run(() => actions.addPanel(tile.type))}
                />
              ))}
              {needle === "" ? (
                <ActionTile
                  icon="more"
                  label={t("toolbar.add.all")}
                  onClick={run(() => actions.addPanel())}
                />
              ) : null}
            </div>
          </>
        )}
        {groups.map((group) => (
          <div key={group.key} className="dash-add__group">
            <p className="dash-add__heading">{t(group.title)}</p>
            <ul className="dash-add__list">
              {group.entries.map((entry) => (
                <li key={entry.key}>
                  <RowButton
                    layout="entry"
                    {...(entry.shortcut === undefined ? {} : shortcutProps(entry.shortcut))}
                    onClick={run(entry.onSelect)}
                  >
                    <Icon name={entry.icon} />
                    <span className="dash-add__entry-text">
                      <span className="dash-add__entry-label">{entry.label}</span>
                      <span className="dash-add__entry-hint">{entry.hint}</span>
                    </span>
                    {entry.shortcut === undefined ? null : (
                      <Keys id={entry.shortcut} className="dash-add__entry-key" />
                    )}
                  </RowButton>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {tiles.length === 0 && groups.length === 0 ? (
          <p className="dash-add__empty" role="status">
            {t("toolbar.add.noMatch")}
          </p>
        ) : null}
      </div>
    </Popover>
  );
}
