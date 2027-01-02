import { useId } from "react";
import { Button } from "../../components/Button";
import { Hint } from "../../components/Hint";
import { IconButton } from "../../components/IconButton";
import type { MenuEntry } from "../../components/Menu";
import { MenuSheet } from "../../components/MenuSheet";
import { Select } from "../../components/Select";
import { SplitButton } from "../../components/SplitButton";
import { Toolbar, ToolbarDivider, ToolbarGroup, ToolbarItem } from "../../components/Toolbar";
import { useI18n } from "../../i18n/i18n";
import { shortcutAria, shortcutText } from "../../shortcuts/registry";
import { usePhone } from "../../styles/breakpoints";
import type { Analysis } from "../analyses/api";
import { type SaveState, savedAgoText, saveEntries } from "../analyses/ExploreSaved";
import { TimeRangePicker } from "../dashboards/TimeRangePicker";
import type { TextRange } from "../dashboards/timeRange";
import type { DatasourceSummary } from "../datasources/api";
import { KindMark } from "../datasources/kindMarks";
import "./workBar.css";

/** A button that opens or closes something beside the query. */
interface Toggle {
  on: boolean;
  toggle: () => void;
  /** The id of what it opened, while that is there. */
  controls?: string | undefined;
}

export interface WorkBarProps {
  sources: readonly DatasourceSummary[];
  source: DatasourceSummary;
  onSource: (id: string) => void;
  /** The saved analysis that is open. */
  saved: Analysis | null;
  meId: string;
  /** Left out without the right to read analyses. */
  onOpen?: (() => void) | undefined;
  history: Toggle;
  onCopyLink: () => void;
  /** The cheat sheet; left out where the source's language has none. */
  help?: Toggle | undefined;
  /** The list of what the source holds; left out where there is none. */
  schema?: Toggle | undefined;
  range: TextRange;
  onRange: (range: TextRange) => void;
  live: Toggle;
  /** Left out without the right to save anything. */
  save?: SaveState | undefined;
  running: boolean;
  runDisabled: boolean;
  /** `withMouse`: a click, not Enter or Space on the focused button. */
  onRun: (withMouse: boolean) => void;
}

/**
 * Explore's one row of tools (board Explore091, frames 3, 11 and 12): the source, quiet icons,
 * time range and Live without a frame, Save with one, and Run as the only filled button. Where it
 * gets narrow the saved note goes first (it also stands in Save's menu), then the icons fold into
 * "More", then Save and Run get short, and at last Live is in "More" too and
 * the source's mark goes. What a person may not use is not there. On a phone it is
 * the source, a menu and Run (frame 14); the time range is in the editor's foot there.
 */
export function WorkBar({
  sources,
  source,
  onSource,
  saved,
  meId,
  onOpen,
  history,
  onCopyLink,
  help,
  schema,
  range,
  onRange,
  live,
  save,
  running,
  runDisabled,
  onRun,
}: WorkBarProps) {
  const { t, language } = useI18n();
  const liveHintId = useId();
  const savedAgo = saved === null ? undefined : savedAgoText(t, language, saved, meId);
  // Without the right to write the open analysis, Save itself is "Save as".
  const asCopy = save !== undefined && saved !== null && !save.mayWrite;
  const saveLabel = asCopy ? t("analyses.menu.saveAs") : t("analyses.explore.save");
  const runLabel = running ? t("explore.bar.running") : t("explore.run");
  const phone = usePhone();
  const pickSource = (
    <Select
      className={phone ? undefined : "work-bar__source"}
      aria-label={t("explore.datasource")}
      value={source.id}
      onChange={onSource}
    >
      {sources.map((one) => (
        <option key={one.id} value={one.id}>
          {one.name}
        </option>
      ))}
    </Select>
  );
  const liveEntry: MenuEntry = {
    kind: "checkbox",
    key: "live",
    label: t("live.explore.toggle"),
    description: t("live.explore.hint"),
    checked: live.on,
    onSelect: live.toggle,
  };
  if (phone) {
    const card = (icon: "history" | "help", label: string, one: Toggle): MenuEntry => ({
      kind: "checkbox",
      key: icon,
      label,
      icon,
      checked: one.on,
      onSelect: one.toggle,
    });
    const saving: MenuEntry[] =
      save === undefined
        ? []
        : saved === null
          ? [
              {
                key: "save",
                label: saveLabel,
                icon: "save",
                disabled: save.busy,
                onSelect: save.actions.save,
              },
            ]
          : [
              {
                kind: "group",
                key: "saving",
                label: savedAgo ?? t("analyses.explore.save"),
                entries: saveEntries(t, save),
              },
            ];
    const entries: MenuEntry[] = [
      ...saving,
      ...(save === undefined ? [] : [{ kind: "separator", key: "afterSave" } as const]),
      ...(onOpen === undefined
        ? []
        : [
            {
              key: "open",
              label: t("analyses.explore.open"),
              icon: "folder",
              onSelect: onOpen,
            } as const,
          ]),
      card("history", t("explore.history.button"), history),
      { key: "copyLink", label: t("explore.bar.copyLink"), icon: "link", onSelect: onCopyLink },
      ...(help === undefined ? [] : [card("help", t("explore.guide.cheatSheet"), help)]),
      liveEntry,
    ];
    return (
      // biome-ignore lint/a11y/useSemanticElements: a group of controls, not a field set
      <div className="work-bar-phone" role="group" aria-label={t("explore.bar.label")}>
        <KindMark kind={source.kind} small />
        <div className="work-bar-phone__source">{pickSource}</div>
        <MenuSheet icon="more" label={t("explore.bar.more")} entries={entries} />
        <Button
          variant="primary"
          aria-label={runLabel}
          disabled={runDisabled}
          onClick={(event) => onRun(event.detail > 0)}
        >
          {running ? runLabel : t("explore.bar.run")}
        </Button>
      </div>
    );
  }
  return (
    <Toolbar label={t("explore.bar.label")} moreLabel={t("explore.bar.more")}>
      <ToolbarGroup>
        <ToolbarItem fold={4}>
          <KindMark kind={source.kind} small />
        </ToolbarItem>
      </ToolbarGroup>
      <ToolbarGroup>
        <ToolbarItem shrink>{pickSource}</ToolbarItem>
        {savedAgo === undefined ? null : (
          <ToolbarItem fold={1}>
            <Hint>{savedAgo}</Hint>
          </ToolbarItem>
        )}
      </ToolbarGroup>
      <ToolbarGroup align="end">
        {onOpen === undefined ? null : (
          <ToolbarItem
            fold={2}
            menuEntry={{
              key: "open",
              label: t("analyses.explore.open"),
              icon: "folder",
              shortcut: "explore.open",
              onSelect: onOpen,
            }}
          >
            <IconButton
              icon="folder"
              label={t("analyses.explore.open")}
              shortcut="explore.open"
              onClick={onOpen}
            />
          </ToolbarItem>
        )}
        <ToolbarItem
          fold={2}
          menuEntry={{
            kind: "checkbox",
            key: "history",
            label: t("explore.history.button"),
            icon: "history",
            checked: history.on,
            onSelect: history.toggle,
          }}
        >
          <IconButton
            icon="history"
            label={t("explore.history.button")}
            pressed={history.on}
            aria-controls={history.controls}
            onClick={history.toggle}
          />
        </ToolbarItem>
        <ToolbarItem
          fold={2}
          menuEntry={{
            key: "copyLink",
            label: t("explore.bar.copyLink"),
            icon: "link",
            onSelect: onCopyLink,
          }}
        >
          <IconButton
            icon="link"
            label={t("explore.bar.copyLink")}
            detail={t("explore.share.hint")}
            onClick={onCopyLink}
          />
        </ToolbarItem>
        {help === undefined ? null : (
          <ToolbarItem
            fold={2}
            menuEntry={{
              kind: "checkbox",
              key: "help",
              label: t("explore.guide.cheatSheet"),
              icon: "help",
              shortcut: "explore.helpPanel",
              checked: help.on,
              onSelect: help.toggle,
            }}
          >
            <IconButton
              icon="help"
              label={t("explore.guide.cheatSheet")}
              shortcut="explore.helpPanel"
              pressed={help.on}
              aria-controls={help.controls}
              onClick={help.toggle}
            />
          </ToolbarItem>
        )}
        {schema === undefined ? null : (
          <ToolbarItem
            fold={2}
            menuEntry={{
              kind: "checkbox",
              key: "schema",
              label: t("explore.schema.title"),
              icon: "rows",
              checked: schema.on,
              onSelect: schema.toggle,
            }}
          >
            <IconButton
              icon="rows"
              label={t("explore.schema.title")}
              pressed={schema.on}
              aria-controls={schema.controls}
              onClick={schema.toggle}
            />
          </ToolbarItem>
        )}
        <ToolbarItem fold={4}>
          <ToolbarDivider />
        </ToolbarItem>
        <ToolbarItem>
          <TimeRangePicker value={range} onChange={onRange} />
        </ToolbarItem>
        <ToolbarItem fold={4} menuEntry={liveEntry}>
          <Button
            variant="ghost"
            pressed={live.on}
            aria-describedby={liveHintId}
            onClick={live.toggle}
          >
            <span
              className={live.on ? "work-bar__dot work-bar__dot--on" : "work-bar__dot"}
              aria-hidden="true"
            />
            {t("live.explore.toggle")}
          </Button>
          <span className="visually-hidden" id={liveHintId}>
            {t("live.explore.hint")}
          </span>
        </ToolbarItem>
        {save === undefined ? null : (
          <ToolbarItem shortFrom={3}>
            {(short) => (
              <SplitButton
                icon="save"
                {...(short ? { "aria-label": saveLabel } : { title: shortcutText("explore.save") })}
                aria-keyshortcuts={shortcutAria("explore.save")}
                // Not disabled while it saves: the focus stays on it.
                loading={save.busy}
                disabledReason={asCopy ? save.copyBlocked : undefined}
                onClick={asCopy ? save.actions.saveAs : save.actions.save}
                menuLabel={t("analyses.explore.more")}
                entries={saved === null ? [] : saveEntries(t, save)}
                header={savedAgo}
              >
                {short ? undefined : saveLabel}
              </SplitButton>
            )}
          </ToolbarItem>
        )}
        <ToolbarItem shortFrom={3}>
          {(short) => (
            <Button
              variant="primary"
              aria-label={runLabel}
              disabled={runDisabled}
              onClick={(event) => onRun(event.detail > 0)}
            >
              {short && !running ? t("explore.bar.run") : runLabel}
            </Button>
          )}
        </ToolbarItem>
      </ToolbarGroup>
    </Toolbar>
  );
}
