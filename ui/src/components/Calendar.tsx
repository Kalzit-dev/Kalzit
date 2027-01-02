import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/i18n";
import { dateTimeFormat } from "../lib/regionalFormat";
import { weekStartDay } from "../lib/timeSettings";
import { normalizeWall, weekdayOf } from "../lib/zonedTime";
import { IconButton } from "./IconButton";
import "./calendar.css";

/** A calendar day, without a time or a zone. */
export interface Day {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

const WEEKS = 6;
const MIDNIGHT = { hour: 0, minute: 0, second: 0, millisecond: 0 };

function normal(day: Day): Day {
  const w = normalizeWall({ ...day, ...MIDNIGHT });
  return { year: w.year, month: w.month, day: w.day };
}

function order(day: Day): number {
  return day.year * 10_000 + day.month * 100 + day.day;
}

function sameDay(a: Day | null, b: Day | null): boolean {
  return a !== null && b !== null && order(a) === order(b);
}

/** The same day, or both times none. */
function sameChoice(a: Day | null, b: Day | null): boolean {
  return a === b || sameDay(a, b);
}

const lastOfMonth = (day: Day): Day => normal({ ...day, month: day.month + 1, day: 0 });

/** The same day some months on, or the last one of a shorter month. */
function addMonths(day: Day, by: number): Day {
  const last = lastOfMonth({ ...day, month: day.month + by });
  return { ...last, day: Math.min(day.day, last.day) };
}

/** The day itself, or the nearest one that can be picked. */
function clamp(day: Day, min: Day | undefined, max: Day | undefined): Day {
  if (min !== undefined && order(day) < order(min)) return min;
  if (max !== undefined && order(day) > order(max)) return max;
  return day;
}

/** "2026-10-20", as text inputs take a day. */
export function dayText(day: Day): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.year}-${pad(day.month)}-${pad(day.day)}`;
}

export interface CalendarProps {
  /**
   * The first chosen day, or null for none. It is the day the calendar opens on; while it is open,
   * it turns to the month of a day that is changed from outside (typed into the field beside it).
   */
  start: Day | null;
  /** The last chosen day: the same as `start` for a single day, a later one for a range. */
  end: Day | null;
  /** Today in the time zone in effect: marked, and the day it opens on without a `start`. */
  today: Day;
  /** The first day that can be picked; the days before it are off and out of reach. */
  min?: Day | undefined;
  /** The last day that can be picked; the days after it are off and out of reach. */
  max?: Day | undefined;
  /** A day was picked, by a click, Enter or Space. */
  onPick: (day: Day) => void;
  /** Names the grid, with the month after it ("Pick the start day"). */
  label: string;
}

/**
 * A month of days to pick one from, for a single day or an end of a range: the content of a
 * popover, or in the flow of a form. The keys of the date grid pattern move the focus: the arrow
 * keys by a day or a week, Page Up and Page Down by a month and with Shift by a year, Home and End
 * to the week's ends. The names and the first day of the week are the person's.
 *
 * It is always six weeks high, so its buttons stay under the pointer from month to month. The
 * chosen days are a quiet tint and bold, the days between them a lighter tint, today underlined.
 */
export function Calendar({ start, end, today, min, max, onPick, label }: CalendarProps) {
  const { t, dateLocale, weekStart } = useI18n();
  const firstDay = weekStartDay(weekStart);
  // The one day in the tab order; the month shown is always its month.
  const [focus, setFocus] = useState<Day>(() => clamp(start ?? today, min, max));
  // A chosen day that changed since (typed beside it) brings its month, also the end's alone.
  const [shown, setShown] = useState({ start, end });
  if (!sameChoice(shown.start, start) || !sameChoice(shown.end, end)) {
    const typed = sameChoice(shown.start, start) ? end : start;
    setShown({ start, end });
    if (typed !== null) {
      setFocus(clamp(typed, min, max));
    }
  }
  const gridRef = useRef<HTMLTableElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) {
      return;
    }
    moved.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
  });

  const first = { ...focus, day: 1 };
  const last = lastOfMonth(focus);
  const lead = (weekdayOf({ ...first, ...MIDNIGHT }) - firstDay + 7) % 7;
  const cells = Array.from({ length: WEEKS * 7 }, (_, i): Day | null => {
    const day = i - lead + 1;
    return day < 1 || day > last.day ? null : { ...first, day };
  });
  const weeks = Array.from({ length: WEEKS }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const atMin = min !== undefined && order(first) <= order(min);
  const atMax = max !== undefined && order(last) >= order(max);

  const utc = (day: Day) => new Date(Date.UTC(day.year, day.month - 1, day.day, 12));
  const weekdayNames = Array.from({ length: 7 }, (_, i) => {
    // 2023-01-01 was a Sunday.
    const date = utc({ year: 2023, month: 1, day: 1 + ((firstDay + i) % 7) });
    return {
      short: dateTimeFormat(dateLocale, { weekday: "narrow", timeZone: "UTC" }).format(date),
      long: dateTimeFormat(dateLocale, { weekday: "long", timeZone: "UTC" }).format(date),
    };
  });
  const monthName = dateTimeFormat(dateLocale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(utc(first));
  const dayName = dateTimeFormat(dateLocale, { dateStyle: "full", timeZone: "UTC" });
  const turned = start !== null && end !== null && order(end) < order(start);
  const low = turned ? end : start;
  const high = turned ? start : end;

  function onKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    // With Ctrl, Alt or the system's key it is the browser's or the page's shortcut.
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    const weekday = (weekdayOf({ ...focus, ...MIDNIGHT }) - firstDay + 7) % 7;
    const months = event.shiftKey ? 12 : 1;
    const steps: Record<string, Day> = {
      ArrowLeft: { ...focus, day: focus.day - 1 },
      ArrowRight: { ...focus, day: focus.day + 1 },
      ArrowUp: { ...focus, day: focus.day - 7 },
      ArrowDown: { ...focus, day: focus.day + 7 },
      PageUp: addMonths(focus, -months),
      PageDown: addMonths(focus, months),
      Home: { ...focus, day: focus.day - weekday },
      End: { ...focus, day: focus.day + (6 - weekday) },
    };
    const next = steps[event.key];
    if (next !== undefined) {
      event.preventDefault();
      moved.current = true;
      setFocus(clamp(normal(next), min, max));
    }
  }

  return (
    <div className="calendar">
      <div className="calendar__head">
        <IconButton
          icon="back"
          tipAlign="start"
          label={t("common.calendar.previousMonth")}
          aria-disabled={atMin || undefined}
          onClick={() => {
            if (!atMin) setFocus(clamp(addMonths(focus, -1), min, max));
          }}
        />
        <span className="calendar__month" aria-live="polite">
          {monthName}
        </span>
        <IconButton
          icon="chevron"
          label={t("common.calendar.nextMonth")}
          aria-disabled={atMax || undefined}
          onClick={() => {
            if (!atMax) setFocus(clamp(addMonths(focus, 1), min, max));
          }}
        />
      </div>
      <table
        className="calendar__grid"
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a table of days that the arrow keys move through is the date grid pattern
        role="grid"
        aria-label={`${label}, ${monthName}`}
        ref={gridRef}
        onKeyDown={onKeyDown}
      >
        <thead>
          <tr>
            {weekdayNames.map((name) => (
              <th key={name.long} scope="col" abbr={name.long} className="calendar__weekday">
                {name.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, row) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the weeks keep their order
            <tr key={row} aria-hidden={week.every((day) => day === null) || undefined}>
              {week.map((day, index) => {
                if (day === null) {
                  // biome-ignore lint/suspicious/noArrayIndexKey: empty cells have only a place
                  return <td key={`empty-${index}`} className="calendar__empty" />;
                }
                const chosen = sameDay(day, start) || sameDay(day, end);
                const between =
                  low !== null &&
                  high !== null &&
                  order(day) > order(low) &&
                  order(day) < order(high);
                const off = !sameDay(clamp(day, min, max), day);
                const classes = [
                  "calendar__day",
                  chosen ? "calendar__day--chosen" : "",
                  between ? "calendar__day--between" : "",
                  sameDay(day, today) ? "calendar__day--today" : "",
                ]
                  .filter((c) => c !== "")
                  .join(" ");
                return (
                  <td key={day.day}>
                    <button
                      type="button"
                      className={classes}
                      tabIndex={sameDay(day, focus) ? 0 : -1}
                      aria-pressed={chosen}
                      aria-current={sameDay(day, today) ? "date" : undefined}
                      aria-disabled={off || undefined}
                      aria-label={dayName.format(utc(day))}
                      onClick={() => {
                        if (off) return;
                        setFocus(day);
                        onPick(day);
                      }}
                    >
                      {day.day}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
