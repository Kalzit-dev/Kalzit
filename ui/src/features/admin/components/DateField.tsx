import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Field, Input } from "../../../components/Field";
import { IconButton } from "../../../components/IconButton";
import { Popover } from "../../../components/Popover";
import { useI18n } from "../../../i18n/i18n";
import { useEscapeLayer } from "../../../lib/layers";
import { useTimeSettings } from "../../../lib/timeSettings";
import { wallOf } from "../../../lib/zonedTime";
import { Calendar, type Day, dayText } from "../../dashboards/Calendar";
import "./dateField.css";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day a `yyyy-mm-dd` text names, or null for a text that is no real day (2026-02-30). */
export function parseDay(text: string): Day | null {
  const match = DAY.exec(text);
  if (match === null) {
    return null;
  }
  const day = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  const date = new Date(Date.UTC(day.year, day.month - 1, day.day));
  return date.getUTCFullYear() === day.year &&
    date.getUTCMonth() === day.month - 1 &&
    date.getUTCDate() === day.day
    ? day
    : null;
}

/** Whether a typed day is something other than empty or a real day: the field shows an error. */
export function isBadDay(text: string): boolean {
  return text.trim() !== "" && parseDay(text.trim()) === null;
}

/**
 * A day typed as `yyyy-mm-dd` or picked on a calendar, as the time range's absolute input does
 * (the kit field and the app's own calendar, not the browser's date input, whose look and popup
 * differ per browser and ignore the theme). The calendar opens next to the field in the kit's
 * popover, which has a width of its own and stays inside the window (`popover`), or pushes down
 * what follows (`inline`, in a dialog); Escape, a click outside or a picked day closes it.
 */
export function DateField({
  label,
  value,
  onChange,
  pickLabel,
  error,
  id,
  calendar = "popover",
}: {
  label: string;
  /** The typed text; `yyyy-mm-dd` once it is a day. */
  value: string;
  onChange: (value: string) => void;
  /** Names the calendar button and the calendar ("Startdatum im Kalender wählen"). */
  pickLabel: string;
  /** A problem with the value other than its form (a day before the start). */
  error?: string | undefined;
  id?: string | undefined;
  calendar?: "popover" | "inline";
}) {
  const { t } = useI18n();
  const settings = useTimeSettings();
  const [open, setOpen] = useState(false);
  // The form error waits until the text is whole (ten characters) or the field is left, so
  // typing "2026-0" is not called wrong; an incomplete text filters nothing meanwhile.
  const [left, setLeft] = useState(false);
  const formError = isBadDay(value) && (left || value.trim().length >= 10);
  const boxRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const inline = calendar === "inline";
  const buttonRef = useRef<HTMLButtonElement>(null);
  const chosen = parseDay(value.trim());
  const today = wallOf(Date.now(), settings.timeZone);
  const firstDay = settings.weekStart === "sunday" ? 0 : settings.weekStart === "saturday" ? 6 : 1;

  // The popover closes itself; these are for the calendar in the flow.
  useEscapeLayer(open && inline, () => {
    setOpen(false);
    buttonRef.current?.focus();
  });

  const onOutsidePointer = useEffectEvent((event: PointerEvent) => {
    if (event.target instanceof Node && boxRef.current?.contains(event.target) !== true) {
      setOpen(false);
    }
  });

  useEffect(() => {
    if (!open || !inline) {
      return;
    }
    const listener = (event: PointerEvent) => onOutsidePointer(event);
    document.addEventListener("pointerdown", listener);
    return () => document.removeEventListener("pointerdown", listener);
  }, [open, inline]);

  const picker = (
    <Calendar
      start={chosen}
      end={chosen}
      today={{ year: today.year, month: today.month, day: today.day }}
      firstDay={firstDay}
      label={pickLabel}
      onPick={(day) => {
        onChange(dayText(day));
        setLeft(false);
        setOpen(false);
        buttonRef.current?.focus();
      }}
    />
  );

  return (
    <Field
      id={id}
      label={label}
      error={formError ? t("serverAdmin.audit.dateInvalid") : error}
      className="admin-date-field"
    >
      <div ref={boxRef}>
        <div className="admin-date-field__row" ref={rowRef}>
          <Input
            mono
            className="admin-date-field__input"
            value={value}
            placeholder={t("serverAdmin.audit.datePlaceholder")}
            inputMode="numeric"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              onChange(event.currentTarget.value);
              setLeft(false);
            }}
            onBlur={() => setLeft(true)}
          />
          <IconButton
            ref={buttonRef}
            icon="calendar"
            label={pickLabel}
            aria-expanded={open}
            aria-controls={open && !inline ? popoverId : undefined}
            onClick={() => setOpen(!open)}
          />
        </div>
        {inline ? (
          open ? (
            <div className="admin-date-field__calendar">{picker}</div>
          ) : null
        ) : (
          <Popover
            open={open}
            onClose={(returnFocus) => {
              setOpen(false);
              if (returnFocus) {
                buttonRef.current?.focus();
              }
            }}
            anchorRef={rowRef}
            id={popoverId}
            title={pickLabel}
            headingLevel={2}
            align="start"
            hideTitle
          >
            {picker}
          </Popover>
        )}
      </div>
    </Field>
  );
}
