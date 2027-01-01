import type { Ref } from "react";
import { Icon } from "./Icon";
import "./treeToggle.css";

export interface TreeToggleProps {
  /** Whether what lies under the row shows. */
  open: boolean;
  /** What a press does now ("Open the span"), for screen readers. */
  label: string;
  /** It was pressed. */
  onToggle: () => void;
  ref?: Ref<HTMLButtonElement> | undefined;
}

/**
 * The chevron that opens and closes a row of a tree or a tree grid, in rows of a fixed height: its
 * least pointer target (`target-pad`) reaches past the chevron and moves nothing. It is for the
 * pointer only: the row has the focus and `aria-expanded`, and the tree opens and closes it with
 * the arrow keys. A press does not reach the row, which would choose it. A row with nothing under
 * it has a `TreeLeaf` there instead, so the names stay in line.
 */
export function TreeToggle({ open, label, onToggle, ref }: TreeToggleProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="tree-toggle target-pad"
      tabIndex={-1}
      aria-expanded={open}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <Icon name="chevron" />
    </button>
  );
}

/** The room of a `TreeToggle` in a row with nothing to open. */
export function TreeLeaf() {
  return <span className="tree-leaf" />;
}
