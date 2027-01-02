// The time picker's popover: quick ranges with a search, recently used ranges, an absolute range
// typed or picked on a calendar, copy and paste. Its own chunk, fetched in the background once a
// picker shows (TimeRangePicker.tsx), so a page with a picker does not wait for it.
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Calendar, type Day, dayText } from "../../components/Calendar";
import { Field, FieldHint, Input } from "../../components/Field";
import { Form } from "../../components/Form";
import { IconButton } from "../../components/IconButton";
import { ListSearch } from "../../components/ListToolbar";
import { Popover } from "../../components/Popover";
import { RowButton } from "../../components/RowButton";
import { useI18n } from "../../i18n/i18n";
import { isComposingKey } from "../../lib/ime";
import { type TimeSettings, useTimeSettings, zoneOption } from "../../lib/timeSettings";
import { wallOf } from "../../lib/zonedTime";
import { useRangeClipboard } from "./rangeClipboard";
import { presetLabel, rangeLabel, zoneOffset } from "./rangeLabel";
import { readRecentRanges } from "./recentRanges";
import {
  delayedNow,
  isRelative,
  PRESETS,
  presetOf,
  resolveRange,
  resolveTime,
  type TextRange,
  toStoredAbsolute,
  typedText,
} from "./timeRange";
import "./dashboards.css";
import "./toolbar.css";
import { type DateLocale, dateTimeFormat } from "../../lib/regionalFormat";

/**
 * Side by side with the absolute range (wide windows) the quick and recent ranges scroll in their
 * column; the popover itself scrolls only in a window lower than it. On a phone the lists take
 * their height (toolbar.css) and the popover is the one scroller.
 */
const PRESETS_NESTED =
  "the ranges scroll in their column beside the absolute range; the popover scrolls only in a window lower than it";

/** "2026-10-20 08:00" is accepted like the ISO form with a T. */
function normalize(text: string): string {
  return text.trim().replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2");
}

/** Absolute input is stored as an ISO time in UTC; relative text is stored as typed. */
function toStored(text: string, settings: TimeSettings): string {
  const value = normalize(text);
  if (isRelative(value)) {
    return value;
  }
  const time = resolveTime(value, Date.now(), false, settings);
  return time === null ? value : toStoredAbsolute(time);
}

/** The zone's name and offset, as the picker's footer shows it: "Europe/Berlin, GMT+2". */
function zoneText(dateLocale: DateLocale, zone: string | null): string {
  const name = zone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = zoneOffset(dateLocale, zone);
  return offset === "" ? name : `${name}, ${offset}`;
}

export function RangePopover({
  id,
  anchor,
  value,
  userId,
  dashboardZone,
  nowDelay,
  onClose,
  onApply,
}: {
  id: string;
  anchor: RefObject<HTMLButtonElement | null>;
  value: TextRange;
  userId: string | undefined;
  dashboardZone: boolean;
  nowDelay: string | undefined;
  onClose: (returnFocus: boolean) => void;
  onApply: (range: TextRange) => void;
}) {
  const { dateLocale, t } = useI18n();
  const settings = useTimeSettings();
  const searchRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const fromId = useId();
  const toId = useId();
  const hintId = useId();
  const formId = useId();
  const searchId = useId();
  const endButtonRef = useRef<HTMLButtonElement>(null);
  // Set when a picked start moves the calendar on to the end, which then takes the focus.
  const toEnd = useRef(false);
  // The fields start with the times of the zone in effect, as people type them.
  const [opened] = useState(() => ({
    from: { stored: value.from, text: typedText(value.from, settings) },
    to: { stored: value.to, text: typedText(value.to, settings) },
  }));
  const [from, setFrom] = useState(opened.from.text);
  const [to, setTo] = useState(opened.to.text);
  const [submitted, setSubmitted] = useState(false);
  const [query, setQuery] = useState("");
  // Which end the calendar picks: open for the start, then for the end.
  const [calendar, setCalendar] = useState<"from" | "to" | null>(null);
  const [recent] = useState(() => (userId === undefined ? [] : readRecentRanges(userId)));
  const current = presetOf(value);
  const clipboard = useRangeClipboard();
  // "Now" as the dashboard reads it, so the preview shows the range its queries will get.
  const now = delayedNow(Date.now(), nowDelay, settings);
  // An end nobody changed keeps its stored text: an hour that the clocks repeat has two.
  const unchanged = { from: from === opened.from.text, to: to === opened.to.text };
  const typed = {
    from: unchanged.from ? opened.from.stored : normalize(from),
    to: unchanged.to ? opened.to.stored : normalize(to),
  };
  const resolved = resolveRange(typed, now, settings);
  const format = dateTimeFormat(dateLocale, {
    dateStyle: "medium",
    timeStyle: "medium",
    ...zoneOption(settings.timeZone),
  });
  const problem = resolved.ok ? undefined : t(`dashboards.time.error.${resolved.error}`);
  const fiscal = settings.fiscalYearStartMonth !== undefined;
  const needle = query.trim().toLowerCase();
  const presets = PRESETS.filter((preset) => fiscal || preset.fiscal !== true).filter(
    (preset) =>
      needle === "" ||
      presetLabel(t, preset).toLowerCase().includes(needle) ||
      `${preset.from} ${preset.to}`.toLowerCase().includes(needle),
  );

  // The search takes the focus, except on a touch screen, where it would open the soft keyboard
  // over the list the person came for: there it stays on the button.
  const [touch] = useState(() => window.matchMedia?.("(pointer: coarse)").matches === true);

  function applyTyped() {
    setSubmitted(true);
    if (resolved.ok) {
      onApply({
        from: unchanged.from ? opened.from.stored : toStored(from, settings),
        to: unchanged.to ? opened.to.stored : toStored(to, settings),
      });
    }
  }

  function pick(day: Day) {
    // The start is the day's midnight, the end its last second, as typed text.
    if (calendar === "to") {
      setTo(`${dayText(day)} 23:59:59`);
      setCalendar(null);
      endButtonRef.current?.focus();
    } else {
      setFrom(`${dayText(day)} 00:00:00`);
      setCalendar("to");
      toEnd.current = true;
    }
  }

  // The picked day goes away with the calendar for the start: the focus goes on to the one for
  // the end, whose name says what is picked now.
  useEffect(() => {
    if (calendar !== "to" || !toEnd.current) {
      return;
    }
    toEnd.current = false;
    document
      .getElementById(formId)
      ?.querySelector<HTMLElement>('[role="grid"] button[tabindex="0"]')
      ?.focus();
  }, [calendar, formId]);

  async function copy() {
    await clipboard.copy(value);
  }

  // A pasted range is applied like a chosen one, so it joins the recent ranges too.
  async function paste() {
    const range = await clipboard.paste();
    if (range !== null) {
      onApply(range);
    }
  }

  const today = wallOf(now, settings.timeZone);
  const fromTime = resolveTime(typed.from, now, false, settings);
  const toTime = resolveTime(typed.to, now, true, settings);
  const dayOf = (ms: number | null): Day | null => {
    if (ms === null) return null;
    const w = wallOf(ms, settings.timeZone);
    return { year: w.year, month: w.month, day: w.day };
  };

  return (
    <Popover
      open
      id={id}
      anchorRef={anchor}
      onClose={onClose}
      title={t("dashboards.time.title")}
      headingLevel={2}
      hideTitle
      size="large"
      detached
      initialFocus={touch ? anchor : searchRef}
    >
      <div className="time-picker">
        <div className="time-picker__body">
          <section className="time-picker__quick" aria-label={t("dashboards.time.presets")}>
            <ListSearch
              ref={searchRef}
              id={searchId}
              label={t("toolbar.time.search")}
              value={query}
              onChange={setQuery}
              onKeyDown={(event) => {
                // Enter takes the first match.
                const first = presets[0];
                if (event.key === "Enter" && first !== undefined && !isComposingKey(event)) {
                  event.preventDefault();
                  onApply({ from: first.from, to: first.to });
                }
              }}
              autoComplete="off"
              spellCheck={false}
            />
            <div className="live-region" role="status">
              {presets.length === 0 ? (
                <p className="time-picker__empty">{t("toolbar.time.noMatch")}</p>
              ) : null}
            </div>
            {presets.length === 0 ? null : (
              <ul className="time-picker__presets" data-scroll-nested={PRESETS_NESTED}>
                {presets.map((preset) => (
                  <li key={`${preset.from}|${preset.to}`}>
                    <RowButton
                      layout="entry"
                      pressed={preset === current}
                      onClick={() => onApply({ from: preset.from, to: preset.to })}
                    >
                      {presetLabel(t, preset)}
                    </RowButton>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="time-picker__absolute" aria-labelledby={`${titleId}-absolute`}>
            <h3 className="time-picker__heading" id={`${titleId}-absolute`}>
              {t("toolbar.time.absolute")}
            </h3>
            <Form id={formId} className="time-picker__form" onSubmit={applyTyped}>
              <FieldHint id={hintId}>{t("dashboards.time.hint")}</FieldHint>
              <Field label={t("dashboards.time.from")} id={fromId}>
                <div className="time-picker__end">
                  <Input
                    mono
                    value={from}
                    onChange={(event) => setFrom(event.currentTarget.value)}
                    aria-describedby={hintId}
                    aria-invalid={
                      submitted && !resolved.ok && resolved.error !== "invalidTo" ? true : undefined
                    }
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <IconButton
                    icon="calendar"
                    label={t("toolbar.calendar.pickStart")}
                    aria-pressed={calendar === "from"}
                    onClick={() => setCalendar((c) => (c === "from" ? null : "from"))}
                  />
                </div>
              </Field>
              <Field label={t("dashboards.time.to")} id={toId}>
                <div className="time-picker__end">
                  <Input
                    mono
                    value={to}
                    onChange={(event) => setTo(event.currentTarget.value)}
                    aria-describedby={hintId}
                    aria-invalid={
                      submitted && !resolved.ok && resolved.error === "invalidTo" ? true : undefined
                    }
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <IconButton
                    ref={endButtonRef}
                    icon="calendar"
                    label={t("toolbar.calendar.pickEnd")}
                    aria-pressed={calendar === "to"}
                    onClick={() => setCalendar((c) => (c === "to" ? null : "to"))}
                  />
                </div>
              </Field>
              {calendar === null ? null : (
                <Calendar
                  key={calendar}
                  start={dayOf(fromTime)}
                  end={dayOf(toTime)}
                  today={{ year: today.year, month: today.month, day: today.day }}
                  label={
                    calendar === "from"
                      ? t("toolbar.calendar.pickStart")
                      : t("toolbar.calendar.pickEnd")
                  }
                  onPick={pick}
                />
              )}
              <p className="time-dialog__resolved" role="status">
                {resolved.ok
                  ? t("dashboards.time.resolved", {
                      from: format.format(resolved.range.from),
                      to: format.format(resolved.range.to),
                    })
                  : submitted
                    ? problem
                    : ""}
              </p>
            </Form>
            {/* Beside the form, so toolbar.css can hold it at the picker's lower edge. */}
            <div className="time-picker__actions">
              <Button variant="primary" type="submit" form={formId}>
                {t("dashboards.time.apply")}
              </Button>
              <IconButton
                icon="copy"
                label={t("toolbar.time.copy")}
                shortcut="time.copy"
                onClick={() => void copy()}
              />
              <IconButton
                icon="paste"
                label={t("toolbar.time.paste")}
                shortcut="time.paste"
                onClick={() => void paste()}
              />
            </div>
            {recent.length === 0 ? null : (
              <div className="time-picker__recent">
                <h3 className="time-picker__heading" id={`${titleId}-recent`}>
                  {t("toolbar.time.recent")}
                </h3>
                <ul
                  className="time-picker__presets"
                  aria-labelledby={`${titleId}-recent`}
                  data-scroll-nested={PRESETS_NESTED}
                >
                  {recent.map((range) => (
                    <li key={`${range.from}|${range.to}`}>
                      <RowButton layout="entry" onClick={() => onApply(range)}>
                        {rangeLabel(t, dateLocale, range, settings.timeZone)}
                      </RowButton>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
        <p className="time-picker__zone">
          {t(dashboardZone ? "toolbar.time.zoneDashboard" : "toolbar.time.zone", {
            zone: zoneText(dateLocale, settings.timeZone),
          })}
        </p>
      </div>
    </Popover>
  );
}
