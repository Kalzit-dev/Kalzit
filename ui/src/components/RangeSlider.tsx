import "./rangeSlider.css";

/** One end of the range: its handle's name and the value in words, which is read out. */
export interface RangeSliderEnd {
  value: number;
  label: string;
  valueText?: string | undefined;
}

export interface RangeSliderProps {
  /** Where the track begins. */
  min: number;
  /** Where the track ends. */
  max: number;
  /** How far a handle moves at once; 1 when left out. */
  step?: number;
  /** The lower handle: its value, its name, and the value in words. */
  low: RangeSliderEnd;
  /** The upper handle, as `low`. */
  high: RangeSliderEnd;
  /** Called with the new value while the lower handle moves. */
  onLow: (value: number) => void;
  /** Called with the new value while the upper handle moves. */
  onHigh: (value: number) => void;
  /** Neither handle can be moved now. */
  disabled?: boolean;
}

/**
 * A part of a range, chosen with a handle at each end on one track: two of the system's sliders,
 * so each is a tab stop with the arrow keys. A handle stops at the other one's value. It shows no
 * numbers: put the picture of the data over it and fields for the exact ends under it. One value
 * alone is a `Slider`.
 */
export function RangeSlider({
  min,
  max,
  step = 1,
  low,
  high,
  onLow,
  onHigh,
  disabled = false,
}: RangeSliderProps) {
  const track = { min, max, step, disabled };
  // The upper handle is drawn last. With no step left above both, only the lower one can move, so
  // it lies on top.
  const lowInFront = low.value > max - step;
  return (
    <div className="range-slider">
      <input
        {...track}
        type="range"
        className={
          lowInFront
            ? "range-slider__handle range-slider__handle--low range-slider__handle--front"
            : "range-slider__handle range-slider__handle--low"
        }
        value={low.value}
        aria-label={low.label}
        aria-valuetext={low.valueText}
        onChange={(event) => {
          const next = Math.min(Number(event.currentTarget.value), high.value);
          if (next !== low.value) onLow(next);
        }}
      />
      <input
        {...track}
        type="range"
        className="range-slider__handle range-slider__handle--high"
        value={high.value}
        aria-label={high.label}
        aria-valuetext={high.valueText}
        onChange={(event) => {
          const next = Math.max(Number(event.currentTarget.value), low.value);
          if (next !== high.value) onHigh(next);
        }}
      />
    </div>
  );
}
