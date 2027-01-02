import "./statusDot.css";

/**
 * What a dot stands for: `danger` (firing, failed), `warning` (pending, late), `success` (fine),
 * `muted` (nothing to say: no data, never ran), `none` for off or paused, drawn as a ring.
 */
export type StatusDotTone = "danger" | "warning" | "success" | "muted" | "none";

/**
 * A small round mark at the start of a row that shows its state at a glance. The word beside it
 * says the state, so the dot itself is hidden from screen readers; where no word stands beside it,
 * `label` names it.
 */
export function StatusDot({
  tone,
  label,
  className,
}: {
  /** The state it shows. */
  tone: StatusDotTone;
  /** The state's name, only where no word beside the dot says it. */
  label?: string | undefined;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
}) {
  const classes = `status-dot status-dot--${tone}${className === undefined ? "" : ` ${className}`}`;
  return label === undefined ? (
    <span className={classes} aria-hidden="true" />
  ) : (
    <span className={classes} role="img" aria-label={label} />
  );
}
