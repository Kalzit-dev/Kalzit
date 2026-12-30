import "./stateStrip.css";

/**
 * The tone of a stretch of a strip, from the state tokens: `danger` (firing), `warning` (pending,
 * an error), `success` (fine), `muted` (no data), `none` (nothing to tell: the empty track).
 */
export type StripTone = "danger" | "warning" | "success" | "muted" | "none";

export interface StripSegment {
  /** Start and end in milliseconds, within the strip's `from` and `to`. */
  from: number;
  to: number;
  tone: StripTone;
  /**
   * The stretch in words, with its state and its time ("Feuert von 15:59 bis 16:20"): what the
   * strip says to screen readers, since the colors say nothing to them.
   */
  text: string;
}

export interface StateStripProps {
  /** Where the strip starts, in milliseconds. */
  from: number;
  /** Where it ends, in milliseconds. */
  to: number;
  /** The stretches, in the order of time. */
  segments: readonly StripSegment[];
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
}

/**
 * States over time as one thin strip (board Redesign089, frames 11 and 20): one stretch per state,
 * its color from the state tokens, never a frame. The colors are drawn for the eye only; every
 * stretch is also said in words, joined into one text beside the strip for screen readers.
 * Pulled out of the timeline of the alerting history, which draws its rows with it.
 */
export function StateStrip({ from, to, segments, className }: StateStripProps) {
  const span = Math.max(to - from, 1);
  return (
    <span className={className === undefined ? "state-strip" : `state-strip ${className}`}>
      <svg
        className="state-strip__track"
        viewBox="0 0 1000 10"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        {segments.map((segment) => (
          <rect
            key={`${segment.from}`}
            className="state-strip__part"
            data-tone={segment.tone}
            x={((segment.from - from) / span) * 1000}
            y={0}
            width={Math.max(((segment.to - segment.from) / span) * 1000, 1)}
            height={10}
          />
        ))}
      </svg>
      <span className="visually-hidden">{segments.map((segment) => segment.text).join("; ")}</span>
    </span>
  );
}
