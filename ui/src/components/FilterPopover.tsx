import { type ReactNode, useId, useRef, useState } from "react";
import { usePhone } from "../styles/breakpoints";
import { Button } from "./Button";
import { FieldGroup } from "./Field";
import { Popover } from "./Popover";
import "./listToolbar.css";

/**
 * A filter of a `ListToolbar` that is more than one choice out of a list (a time range with days
 * of its own, the filters used least): a button that opens its controls in a `Popover`. With a
 * `value` it looks like a `LabelledSelect` ("Zeitraum | Letzte 7 Tage"), without one it is a plain
 * button ("Filter (1)"). What is set inside applies at once, with the popover still open.
 *
 * On a phone the filters of a list already stand in a sheet (`ListFilters`); there its controls
 * stand in the sheet themselves, as a group under the label where there is a `value`.
 */
export function FilterPopover({
  label,
  value,
  children,
}: {
  /** What is filtered; the plain button's own words. */
  label: string;
  /** What is set, in a few words; without it the button shows only its label. */
  value?: string | undefined;
  children: ReactNode;
}) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const id = useId();
  if (phone) {
    return value === undefined ? children : <FieldGroup label={label}>{children}</FieldGroup>;
  }
  const opens = {
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    "aria-controls": open ? `${id}-popover` : undefined,
    onClick: () => setOpen(!open),
  } as const;
  return (
    <>
      {value === undefined ? (
        <Button ref={button} {...opens}>
          {label}
        </Button>
      ) : (
        <div ref={frame} className="labelled-select">
          <label className="labelled-select__label" id={`${id}-label`} htmlFor={`${id}-button`}>
            {label}
          </label>
          {/* Named by the label and by what is set: a label alone would hide the button's words. */}
          <button
            ref={button}
            id={`${id}-button`}
            type="button"
            className="select labelled-select__select"
            aria-labelledby={`${id}-label ${id}-value`}
            {...opens}
          >
            <span id={`${id}-value`}>{value}</span>
          </button>
        </div>
      )}
      <Popover
        id={`${id}-popover`}
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={button}
        frameRef={frame}
        title={label}
        align="start"
        hideTitle
      >
        <div className="filter-sheet">{children}</div>
      </Popover>
    </>
  );
}
