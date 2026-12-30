import { Button } from "../../components/Button";
import { Drawer } from "../../components/Drawer";
import { IconButton } from "../../components/IconButton";
import { LabelledSelect } from "../../components/ListToolbar";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { type Translate, useI18n } from "../../i18n/i18n";
import { intervalLabel, intervalShort, refreshIntervals } from "./refresh";
import "./toolbar.css";

/** Live updates of a dashboard: off, on, or paused by the person. */
export type LiveChoice = "off" | "on" | "paused";

/** What runs on its own: its name in full, and the short text beside the refresh button. */
export function refreshState(
  t: Translate,
  seconds: number | undefined,
  live: LiveChoice,
): { label: string; text: string } | null {
  if (live !== "off") {
    return live === "paused"
      ? { label: t("live.menu.labelPaused"), text: t("live.paused") }
      : { label: t("live.menu.label"), text: t("live.on") };
  }
  return seconds !== undefined && seconds > 0
    ? {
        label: t("toolbar.refresh.menuRunning", { interval: intervalLabel(t, seconds) }),
        text: intervalShort(seconds),
      }
    : null;
}

interface RefreshControlProps {
  /** Runs the queries again now. */
  onRefresh: () => void;
  /** The automatic refresh running, in seconds; 0 is off. Without it, no interval menu. */
  seconds?: number;
  onSeconds?: (seconds: number) => void;
  /** The dashboard's own interval list. */
  intervals?: readonly number[] | undefined;
  /** Live updates, offered in the interval menu when given. */
  live?: LiveChoice | undefined;
  onLive?: ((live: LiveChoice) => void) | undefined;
  /**
   * The icon alone, without the word (the panel editor's bar, a phone). `seconds` and `live`
   * without their setters show beside it what runs on its own; a phone chooses it in
   * `AutoRefreshSheet`.
   */
  compact?: boolean;
  /** The lone button with the frame of the secondary buttons beside it (a phone's row). */
  framed?: boolean;
  /**
   * One button for all of it, where the row is narrow and something runs on its own: it says what
   * runs, and its menu starts with "Refresh now".
   */
  joined?: boolean;
  /** While the queries run: the icon turns (aria-busy). */
  busy?: boolean;
}

/**
 * Refresh as a split button: the icon runs the queries now, the part beside it chooses the
 * automatic refresh (showing the interval while one runs) or live updates, which replace it.
 */
export function RefreshControl({
  onRefresh,
  seconds,
  onSeconds,
  intervals,
  live = "off",
  onLive,
  compact = false,
  framed = false,
  joined = false,
  busy = false,
}: RefreshControlProps) {
  const { t } = useI18n();
  const liveOn = live !== "off";
  const running = refreshState(t, seconds, live);
  const entries: ToolbarMenuEntry[] =
    seconds === undefined || onSeconds === undefined
      ? []
      : [0, ...refreshIntervals(intervals, seconds)].map((value) => ({
          kind: "radio" as const,
          key: String(value),
          label: intervalLabel(t, value),
          checked: !liveOn && value === seconds,
          onSelect: () => {
            onLive?.("off");
            onSeconds(value);
          },
        }));
  if (onLive !== undefined) {
    entries.push(
      { kind: "separator", key: "live-sep" },
      {
        kind: "radio",
        key: "live",
        label: t("live.menu.live"),
        checked: liveOn,
        onSelect: () => onLive(live === "paused" ? "paused" : "on"),
      },
    );
    if (liveOn) {
      entries.push(
        live === "paused"
          ? { key: "resume", label: t("live.menu.resume"), onSelect: () => onLive("on") }
          : { key: "pause", label: t("live.menu.pause"), onSelect: () => onLive("paused") },
      );
    }
  }
  const alone = entries.length === 0;
  const one = joined && running !== null;
  const word = compact ? undefined : (
    <span className="dash-toolbar__text">{t("dashboards.refresh")}</span>
  );
  const button = (
    <IconButton
      icon="refresh"
      framed={framed}
      label={
        // Without the menu beside it the button itself says what runs on its own.
        alone && running !== null
          ? `${t("dashboards.refresh")}, ${running.label}`
          : t("dashboards.refresh")
      }
      text={
        word ??
        (alone && running !== null ? (
          <span className="dash-toolbar__running">{running.text}</span>
        ) : undefined)
      }
      aria-busy={busy || undefined}
      onClick={onRefresh}
    />
  );
  // One button is no split control: it has its own frame and corners.
  if (alone) {
    return button;
  }
  return (
    // One menu in both forms: its button stays the same element, so the focus that comes back to
    // it stays there when a choice in the menu starts or stops something.
    <div
      className={one ? "dash-toolbar__part" : "split-control"}
      {...(one ? {} : { role: "group", "aria-label": t("dashboards.refresh") })}
    >
      {one ? null : button}
      <ToolbarMenu
        icon={one ? "refresh" : "chevronDown"}
        framed={one}
        busy={one && busy}
        label={running?.label ?? t("dashboards.refresh.auto")}
        text={running?.text}
        className={one ? undefined : "split-control__menu"}
        entries={
          one
            ? [
                {
                  key: "now",
                  label: t("dashboards.refresh"),
                  icon: "refresh",
                  onSelect: onRefresh,
                },
                { kind: "separator", key: "now-sep" },
                ...entries,
              ]
            : entries
        }
      />
    </div>
  );
}

/** The select's value for live updates; the intervals use their seconds. */
const LIVE = "live";

/**
 * The automatic refresh on a phone: the same intervals and live updates as in the menu beside the
 * refresh button, as a sheet from below that the toolbar's "…" opens (phone audit D7).
 */
export function AutoRefreshSheet({
  open,
  onClose,
  seconds,
  onSeconds,
  intervals,
  live,
  onLive,
}: {
  open: boolean;
  onClose: () => void;
  seconds: number;
  onSeconds: (seconds: number) => void;
  intervals: readonly number[] | undefined;
  live: LiveChoice;
  onLive: (live: LiveChoice) => void;
}) {
  const { t } = useI18n();
  return (
    <Drawer edge="bottom" title={t("dashboards.refresh.auto")} open={open} onClose={onClose}>
      <LabelledSelect
        className="dash-refresh-choice"
        label={t("toolbar.refresh.when")}
        value={live === "off" ? String(seconds) : LIVE}
        onChange={(value) => {
          if (value === LIVE) {
            onLive("on");
          } else {
            onLive("off");
            onSeconds(Number(value));
          }
        }}
      >
        {[0, ...refreshIntervals(intervals, seconds)].map((value) => (
          <option key={value} value={String(value)}>
            {intervalLabel(t, value)}
          </option>
        ))}
        <option value={LIVE}>{t("live.menu.live")}</option>
      </LabelledSelect>
      {live === "off" ? null : (
        <Button onClick={() => onLive(live === "paused" ? "on" : "paused")}>
          {live === "paused" ? t("live.menu.resume") : t("live.menu.pause")}
        </Button>
      )}
    </Drawer>
  );
}
