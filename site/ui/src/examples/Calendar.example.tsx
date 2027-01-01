import { useState } from "react";
import { Calendar, type Day } from "../../../../ui/src/components/Calendar";
import { CALENDAR_TEXT } from "./Calendar.spec";
import type { ExampleProps } from "./types";

const june = (day: number): Day => ({ year: 2026, month: 6, day });

/** The page Calendar: a day of a fixed month, or a range, so the pictures stay the same. */
export default function CalendarExample({ locale, values }: ExampleProps) {
  const [day, setDay] = useState(june(10));
  const range = values.kind === "range";
  const limits = values.limits === "on";
  return (
    <div className="s-field">
      <Calendar
        label={CALENDAR_TEXT[locale].label}
        start={range ? june(9) : day}
        end={range ? june(18) : day}
        today={june(17)}
        min={limits ? june(5) : undefined}
        max={limits ? june(23) : undefined}
        onPick={setDay}
      />
    </div>
  );
}
