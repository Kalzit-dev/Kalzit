import { useState } from "react";
import { Calendar, type Day } from "../components/Calendar";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The tenth part of the gallery: the month of days. A group of its own, so the pictures of the
 * other groups stay as they are. Its days are fixed, so the pictures are the same every day.
 */

const TODAY: Day = { year: 2026, month: 6, day: 17 };

export function Calendars() {
  const g = useGalleryText();
  const [day, setDay] = useState<Day>({ year: 2026, month: 6, day: 10 });
  return (
    <Group id="kit-calendar" title={g("kitGallery.calendar")}>
      <Case name="Calendar: one day, today underlined">
        <div className="kit-gallery__calendar">
          <Calendar
            start={day}
            end={day}
            today={TODAY}
            label={g("kitGallery.pointInTime")}
            onPick={setDay}
          />
        </div>
      </Case>
      <Case name="Calendar: a range, with a first and a last day that can be picked">
        <div className="kit-gallery__calendar">
          <Calendar
            start={{ year: 2026, month: 6, day: 9 }}
            end={{ year: 2026, month: 6, day: 18 }}
            today={TODAY}
            min={{ year: 2026, month: 6, day: 5 }}
            max={{ year: 2026, month: 6, day: 23 }}
            label={g("kitGallery.pointInTime")}
            onPick={() => undefined}
          />
        </div>
      </Case>
    </Group>
  );
}
