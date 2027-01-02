import { type ReactNode, useState } from "react";
import { Button } from "../../components/Button";
import { FieldError } from "../../components/Field";
import { IconButton } from "../../components/IconButton";
import { Toolbar, ToolbarGroup, ToolbarItem } from "../../components/Toolbar";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import "./toolbar.css";

/** The step from which the range is short and the settings are an icon. */
const SHORT = 1;
/** The step from which words are short, and the settings and an idle refresh are in "More". */
const SHORTEST = 2;

/**
 * On the refresh: switched off in its own menu it folds into "More" where the row is narrow, and
 * the focus goes there with it.
 */
function followIntoMore(part: HTMLElement | null): (() => void) | undefined {
  if (part === null) {
    return undefined;
  }
  // Runs before the browser takes the part out.
  return () => {
    const tools = part.closest(".dash-toolbar__tools");
    if (tools === null || !part.contains(document.activeElement)) {
      return;
    }
    // Once the row stands as it stays: it may fold a step further in the same moment.
    queueMicrotask(() => {
      if (!part.isConnected) {
        tools.querySelector<HTMLElement>("[data-more] button")?.focus();
      }
    });
  };
}

/**
 * The tools of the dashboard's toolbar while editing, from tablet width up (board
 * DashboardTopbar, frame 5): one row at the right that folds in two steps and never wraps. Save is
 * always there and blocked until something changed, so nothing moves with the first change.
 */
export function EditTools({
  presence,
  comments,
  time,
  refresh,
  refreshRuns,
  add,
  onSettings,
  onLeave,
  onSave,
  savable,
  more,
  rangeError,
}: {
  /** Who else has the dashboard open, first in the row. */
  presence?: ReactNode;
  /** Left out where comments are off; where the row is narrowest it is in "More". */
  comments?: { count: number; open: boolean; toggle: () => void } | undefined;
  /** The time range's button; `short` with the shorter name of the range. */
  time: (short: boolean) => ReactNode;
  /** Refresh with its menu; `short` as one button that says what runs. */
  refresh: (short: boolean) => ReactNode;
  /** An interval or live updates run: they show at every width. */
  refreshRuns: boolean;
  /** Add with its popover; `short` as its icon alone. */
  add?: ((short: boolean) => ReactNode) | undefined;
  /** Left out without the right to edit the settings. */
  onSettings?: (() => void) | undefined;
  onLeave: () => void;
  onSave: () => void;
  savable: boolean;
  /** The overflow menu, with what the row has no room for now. */
  more: (folded: {
    refresh: boolean;
    settings: boolean;
    comments: boolean;
  }) => readonly ToolbarMenuEntry[];
  rangeError?: string | undefined;
}) {
  const { t } = useI18n();
  const [level, setLevel] = useState(0);
  const shortest = level >= SHORTEST;
  return (
    <div className="dash-toolbar__tools dash-toolbar__tools--edit" data-shortcuts="time">
      <Toolbar label={t("toolbar.editing")} moreLabel={t("toolbar.more")} onLevelChange={setLevel}>
        <ToolbarGroup align="end">
          {presence === undefined || presence === null ? null : (
            <ToolbarItem key="presence">{presence}</ToolbarItem>
          )}
          {comments === undefined ? null : (
            <ToolbarItem key="comments" shortFrom={SHORT} fold={SHORTEST}>
              {(short) => (
                <Button
                  variant="ghost"
                  icon="channel"
                  pressed={comments.open}
                  aria-label={t("comments.toolbarCount", { count: comments.count })}
                  onClick={comments.toggle}
                >
                  {short ? null : t("comments.title")}
                  {comments.count === 0 ? null : ` ${comments.count}`}
                </Button>
              )}
            </ToolbarItem>
          )}
          <ToolbarItem key="time" shortFrom={SHORT}>
            {time}
          </ToolbarItem>
          <ToolbarItem
            key="refresh"
            fold={refreshRuns ? undefined : SHORTEST}
            shortFrom={refreshRuns ? SHORT : undefined}
          >
            {(short) => (
              <span ref={followIntoMore} className="dash-toolbar__part">
                {refresh(short)}
              </span>
            )}
          </ToolbarItem>
          {add === undefined ? null : (
            <ToolbarItem key="add" shortFrom={SHORTEST}>
              {add}
            </ToolbarItem>
          )}
          {onSettings === undefined ? null : (
            <ToolbarItem key="settings" shortFrom={SHORT} fold={SHORTEST}>
              {(short) =>
                short ? (
                  <IconButton
                    icon="settings"
                    label={t("dashboards.settings")}
                    onClick={onSettings}
                  />
                ) : (
                  <Button variant="ghost" onClick={onSettings}>
                    {t("dashboards.settings")}
                  </Button>
                )
              }
            </ToolbarItem>
          )}
          <ToolbarItem key="leave" shortFrom={SHORTEST}>
            {(short) => (
              // With unsaved changes it asks before they are dropped.
              <Button aria-label={t("dashboards.doneEditing")} onClick={onLeave}>
                {short ? t("toolbar.finish") : t("dashboards.doneEditing")}
              </Button>
            )}
          </ToolbarItem>
          <ToolbarItem key="save" shortFrom={SHORTEST}>
            {(short) => (
              <Button
                // Blocked it is neutral and readable, not a pale copper.
                variant={savable ? "primary" : "secondary"}
                aria-label={t("dashboards.save")}
                onClick={onSave}
                disabled={!savable}
              >
                {short ? t("dashboards.save.submit") : t("dashboards.save")}
              </Button>
            )}
          </ToolbarItem>
          <ToolbarItem key="more">
            <span className="dash-toolbar__part" data-more="">
              <ToolbarMenu
                label={t("toolbar.more")}
                icon="more"
                entries={more({
                  refresh: shortest && !refreshRuns,
                  settings: shortest,
                  comments: shortest,
                })}
              />
            </span>
          </ToolbarItem>
        </ToolbarGroup>
      </Toolbar>
      {rangeError === undefined ? null : <FieldError announce={false}>{rangeError}</FieldError>}
    </div>
  );
}
