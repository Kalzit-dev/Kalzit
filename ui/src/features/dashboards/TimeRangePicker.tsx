import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { IconButton, WithTooltip } from "../../components/IconButton";
import { useI18n } from "../../i18n/i18n";
import { useTimeSettings } from "../../lib/timeSettings";
import type { RangePopover } from "./RangePopover";
import { useRangeClipboard } from "./rangeClipboard";
import { rangeLabel, shortRangeLabel, zoneOffset } from "./rangeLabel";
import { rememberRange } from "./recentRanges";
import { shiftRange, type TextRange, zoomOutRange } from "./timeRange";
import { type TimeShortcut, useTimeShortcuts } from "./timeShortcuts";
import "./dashboards.css";
import "./toolbar.css";

type Popover = typeof RangePopover;

// The popover is a chunk of its own (RangePopover.tsx): a page with a picker fetches it once the
// picker shows, in the background, and opening the picker renders it as soon as it is there.
let loadedPopover: Popover | null = null;
let loadingPopover: Promise<Popover> | null = null;

function loadPopover(): Promise<Popover> {
  loadingPopover ??= import("./RangePopover").then(
    (module) => {
      loadedPopover = module.RangePopover;
      return module.RangePopover;
    },
    (error: unknown) => {
      // A failed fetch is tried again with the next picker that shows or opens.
      loadingPopover = null;
      throw error;
    },
  );
  return loadingPopover;
}

/** The popover component once loaded; starts the download when the picker first shows. */
function usePopover(open: boolean): Popover | null {
  const [popover, setPopover] = useState<Popover | null>(() => loadedPopover);
  useEffect(() => {
    if (popover !== null) {
      return;
    }
    let live = true;
    loadPopover().then(
      (component) => {
        // Rendered at once when it is opened; while closed it waits for the next render.
        if (live && open) {
          setPopover(() => component);
        }
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [open, popover]);
  return popover ?? (open ? loadedPopover : null);
}

interface TimeRangePickerProps {
  value: TextRange;
  onChange: (range: TextRange) => void;
  /** What the range is for, in the button's accessible name ("Default time range: ..."). */
  name?: string;
  /** The signed-in account: the ranges it applied are offered again (kept in this browser). */
  userId?: string | undefined;
  /** Whether the zone in effect is the dashboard's own (named in the footer). */
  dashboardZone?: boolean;
  /** Shows the zone's offset in the button, after the range. */
  showZone?: boolean;
  /** The dashboard's now delay ("1m"): the preview of a typed range resolves with it. */
  nowDelay?: string | undefined;
  /**
   * A frame like the secondary buttons beside it, for a row of framed buttons (a saved
   * analysis' toolbar): where the row wraps, its frame starts on the text's edge above it.
   */
  framed?: boolean;
  /**
   * In a phone's row (board MobileNav): without the chevron, and with a shorter text that the row
   * shows where the whole one has no room (toolbarFold.ts).
   */
  phoneRow?: boolean;
  /** With the range's shorter name, where it has one (a row that folds, EditTools.tsx). */
  brief?: boolean;
}

/**
 * The time range button and its popover: quick ranges with a search, recently used ranges,
 * an absolute range typed or picked on a calendar, copy and paste. The popover is not modal:
 * Escape, a click outside or leaving it with Tab closes it.
 */
export function TimeRangePicker({
  value,
  onChange,
  name,
  userId,
  dashboardZone = false,
  showZone = false,
  nowDelay,
  framed = false,
  phoneRow = false,
  brief = false,
}: TimeRangePickerProps) {
  const { dateLocale, language, t, timeZone } = useI18n();
  const [open, setOpen] = useState(false);
  const Popover = usePopover(open);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const label = rangeLabel(t, dateLocale, value, timeZone);
  const shorter =
    phoneRow || brief ? shortRangeLabel(t, language, value, dateLocale, timeZone) : undefined;
  const short = phoneRow ? shorter : undefined;
  const zone = showZone ? zoneOffset(dateLocale, timeZone) : "";
  // The name holds what the button shows, the zone included.
  const shown = zone === "" ? label : `${label} ${zone}`;
  const accessible =
    name === undefined
      ? t("dashboards.time.buttonLabel", { range: shown })
      : t("dashboards.time.buttonFor", { name, range: label });
  return (
    <>
      <WithTooltip label={t("dashboards.time.title")}>
        <Button
          ref={buttonRef}
          variant={framed ? "secondary" : "ghost"}
          className="time-picker__button"
          // On the narrowest phones the range takes two lines by design (toolbarFold.ts).
          data-layout={phoneRow ? undefined : "one-line"}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          aria-label={accessible}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="time-picker__clock">
            <Icon name="clock" />
          </span>
          <span
            className={`time-picker__label ${phoneRow ? "time-picker__label--fit" : "truncate"}`}
            title={label}
          >
            <span className={short === undefined ? undefined : "time-picker__whole"}>
              {(brief ? shorter : undefined) ?? label}
            </span>
            {short === undefined ? null : <span className="time-picker__short">{short}</span>}
          </span>
          {/* A space, so the text reads as the name does: "Last 6 hours GMT+2". */}
          {zone === "" ? null : " "}
          {zone === "" ? null : <span className="time-picker__zone-tag">{zone}</span>}
          {phoneRow ? null : <Icon name="chevronDown" className="time-picker__chevron" />}
        </Button>
      </WithTooltip>
      {open && Popover !== null ? (
        <Popover
          id={popoverId}
          anchor={buttonRef}
          value={value}
          userId={userId}
          dashboardZone={dashboardZone}
          nowDelay={nowDelay}
          onClose={(returnFocus) => {
            setOpen(false);
            if (returnFocus) {
              buttonRef.current?.focus();
            }
          }}
          onApply={(range) => {
            setOpen(false);
            buttonRef.current?.focus();
            if (userId !== undefined) {
              rememberRange(userId, range);
            }
            onChange(range);
          }}
        />
      ) : null}
    </>
  );
}

/** Moves the range back or forward by its own length, or doubles it. */
export interface RangeSteps {
  back: () => void;
  forward: () => void;
  zoomOut: () => void;
}

/**
 * The steps of a time range: the buttons beside the picker, their shortcuts, and on a phone the
 * entries of the dashboard's overflow menu.
 */
export function useRangeSteps(value: TextRange, onChange: (range: TextRange) => void): RangeSteps {
  const settings = useTimeSettings();
  // The ranges asked for that the page does not show yet: a new range shows only with the new
  // address, and a second quick step starts from where the first one leads, not from `value`.
  const asked = useRef<TextRange[]>([]);
  const { from, to } = value;
  useLayoutEffect(() => {
    const at = asked.current.findLastIndex((range) => range.from === from && range.to === to);
    asked.current = at === -1 ? [] : asked.current.slice(at + 1);
  }, [from, to]);
  const step = (next: (range: TextRange) => TextRange | null) => {
    const range = next(asked.current.at(-1) ?? value);
    if (range !== null) {
      asked.current.push(range);
      onChange(range);
    }
  };
  return {
    back: () => step((range) => shiftRange(range, -1, Date.now(), settings)),
    forward: () => step((range) => shiftRange(range, 1, Date.now(), settings)),
    zoomOut: () => step((range) => zoomOutRange(range, Date.now(), settings)),
  };
}

interface TimeControlsProps {
  value: TextRange;
  onChange: (range: TextRange) => void;
  userId?: string | undefined;
  dashboardZone?: boolean;
  /** Listen for the time shortcuts (t and Left, Right, z, c, v). */
  shortcuts?: boolean;
  /** Only the range button (the panel editor's bar, a phone); the shortcuts still work. */
  compact?: boolean;
  /** Compact in a row of framed buttons (a phone): the button has a frame as they do. */
  framed?: boolean;
  /** Compact with a frame, among the tools while editing: `brief` with the range's shorter name. */
  chip?: "whole" | "brief" | undefined;
  /** The dashboard's now delay, for the picker's preview. */
  nowDelay?: string | undefined;
}

/**
 * The time range with its neighbors: move back, the picker, move forward, zoom out. The same
 * controls in the dashboard toolbar and in the panel editor's bar.
 */
export function TimeControls({
  value,
  onChange,
  userId,
  dashboardZone = false,
  shortcuts = false,
  compact = false,
  framed = false,
  chip,
  nowDelay,
}: TimeControlsProps) {
  const { t } = useI18n();
  const steps = useRangeSteps(value, onChange);
  const clipboard = useRangeClipboard();

  function run(shortcut: TimeShortcut) {
    switch (shortcut) {
      case "back":
        steps.back();
        break;
      case "forward":
        steps.forward();
        break;
      case "zoomOut":
        steps.zoomOut();
        break;
      case "copy":
        void clipboard.copy(value);
        break;
      case "paste":
        void clipboard.paste().then((range) => {
          if (range !== null) {
            if (userId !== undefined) {
              rememberRange(userId, range);
            }
            onChange(range);
          }
        });
        break;
    }
  }
  useTimeShortcuts(shortcuts, run);

  if (compact || chip !== undefined) {
    return (
      <TimeRangePicker
        value={value}
        onChange={onChange}
        userId={userId}
        dashboardZone={dashboardZone}
        nowDelay={nowDelay}
        framed={framed || chip !== undefined}
        phoneRow={framed}
        brief={chip === "brief"}
      />
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a set of form fields
    <div
      className="time-controls"
      data-shortcuts="time"
      role="group"
      aria-label={t("toolbar.time.controls")}
    >
      <IconButton
        icon="chevronsLeft"
        label={t("toolbar.time.back")}
        shortcut="time.back"
        className="time-controls__step"
        onClick={steps.back}
      />
      <TimeRangePicker
        value={value}
        onChange={onChange}
        userId={userId}
        dashboardZone={dashboardZone}
        nowDelay={nowDelay}
        showZone
      />
      <IconButton
        icon="chevronsRight"
        label={t("toolbar.time.forward")}
        shortcut="time.forward"
        className="time-controls__step"
        onClick={steps.forward}
      />
      <IconButton
        icon="zoomOut"
        label={t("toolbar.time.zoomOut")}
        shortcut="time.zoomOut"
        onClick={steps.zoomOut}
      />
    </div>
  );
}
