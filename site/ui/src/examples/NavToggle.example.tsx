import { useId, useState } from "react";
import { Icon } from "../../../../ui/src/components/Icon";
import { NavToggle } from "../../../../ui/src/components/NavToggle";
import { NAV_TOGGLE_TEXT } from "./NavToggle.spec";
import type { ExampleProps } from "./types";

/** The page NavToggle: a button that shows and hides the pages of a group. */
export default function NavToggleExample({ locale }: ExampleProps) {
  const text = NAV_TOGGLE_TEXT[locale];
  const id = useId();
  const [open, setOpen] = useState(true);
  return (
    <div className="s-stack">
      <div className="s-row">
        <NavToggle
          label={text.label}
          expanded={open}
          controls={open ? id : undefined}
          className="s-trigger"
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "chevronUp" : "chevronDown"} />
        </NavToggle>
        Dashboards
      </div>
      {open ? (
        <ul id={id}>
          {text.pages.map((page) => (
            <li key={page}>{page}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
