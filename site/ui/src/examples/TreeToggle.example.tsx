import { useState } from "react";
import { TreeLeaf, TreeToggle } from "../../../../ui/src/components/TreeToggle";
import { TREE_TEXT } from "./TreeToggle.spec";
import type { ExampleProps } from "./types";

/** The page TreeToggle: a row with a chevron, and the rows under it that have none. */
export default function TreeToggleExample({ locale }: ExampleProps) {
  const text = TREE_TEXT[locale];
  const [open, setOpen] = useState(true);
  const [root, ...leaves] = text.rows;
  return (
    <div>
      <div className="s-tree-row">
        <TreeToggle
          open={open}
          label={open ? text.close : text.open}
          onToggle={() => setOpen(!open)}
        />
        {root}
      </div>
      {open
        ? leaves.map((name) => (
            <div key={name} className="s-tree-row s-tree-row--deeper">
              <TreeLeaf />
              {name}
            </div>
          ))
        : null}
    </div>
  );
}
