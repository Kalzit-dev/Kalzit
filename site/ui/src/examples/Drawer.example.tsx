import { useEffect, useState } from "react";
import { Button } from "../../../../ui/src/components/Button";
import { Drawer } from "../../../../ui/src/components/Drawer";
import { DRAWER_TEXT } from "./Drawer.spec";
import type { ExampleProps } from "./types";

/** The page Drawer: a button opens the details of one request from the end edge. */
export default function DrawerExample({ locale, values }: ExampleProps) {
  const text = DRAWER_TEXT[locale];
  const [open, setOpen] = useState(values.open === "on");
  useEffect(() => setOpen(values.open === "on"), [values.open]);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{text.open}</Button>
      <Drawer title={text.title} open={open} onClose={() => setOpen(false)}>
        <dl className="s-facts">
          {text.rows.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Drawer>
    </>
  );
}
