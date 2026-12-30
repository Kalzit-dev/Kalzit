import "./rangeSlider.css";

/** One end of the range: its handle's name and the value in words, which is read out. */
export interface RangeSliderEnd {
  value: number;
  label: string;
  valueText?: string | undefined;
}

export interface RangeSliderProps {
  min: number;
  max: number;
  step?: number;
  low: RangeSliderEnd;
  high: RangeSliderEnd;
  onLow: (value: number) => void;
  onHigh: (value: number) => void;
  disabled?: boolean;
}

/**
 * A part of a range, chosen with a handle at each end on one track: two of the system's sliders,
 * so each is a tab stop with the arrow keys. The handles may pass each other; the place sorts the
 * two values. It shows no numbers: put the picture of the data over it and fields for the exact
 * ends under it. One value alone is a `Slider`.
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
  const track = { type: "range", className: "range-slider__handle", min, max, step, disabled };
  return (
    <div className="range-slider">
      <input
        {...track}
        value={low.value}
        aria-label={low.label}
        aria-valuetext={low.valueText}
        onChange={(event) => onLow(Number(event.currentTarget.value))}
      />
      <input
        {...track}
        value={high.value}
        aria-label={high.label}
        aria-valuetext={high.valueText}
        onChange={(event) => onHigh(Number(event.currentTarget.value))}
      />
    </div>
  );
}
