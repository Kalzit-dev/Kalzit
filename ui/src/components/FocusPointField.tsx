import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef } from "react";
import { FieldGroup } from "./Field";
import { NumberInput } from "./NumberStepper";
import "./focusPoint.css";

export interface FocusPoint {
  x: number;
  y: number;
}

export interface FocusPointFieldProps {
  /** The picture's address. */
  src: string;
  /** Where the point is, in whole percentages from the left and from the top. */
  value: FocusPoint;
  /** Called with whole percentages, and only when the point is another one. */
  onChange: (value: FocusPoint) => void;
  /** Names the picture as a control, with where the point is and how to move it. */
  areaLabel: string;
  /** Above the two number fields. */
  numbersLabel: string;
  /** Names the number field of the distance from the left. */
  xLabel: string;
  /** Names the number field of the distance from the top. */
  yLabel: string;
  /** Shown, but the point cannot be moved now. */
  disabled?: boolean;
}

/** One press of an arrow key, in percent. */
const STEP = 5;

const within = (value: number) => Math.min(100, Math.max(0, Math.round(value)));

/**
 * The point of a picture that stays visible however it is cropped: a click into the picture or
 * the arrow keys move the mark, and two number fields say and take the same in percent.
 */
export function FocusPointField({
  src,
  value,
  onChange,
  areaLabel,
  numbersLabel,
  xLabel,
  yLabel,
  disabled = false,
}: FocusPointFieldProps) {
  const area = useRef<HTMLButtonElement>(null);
  const { x, y } = value;
  useLayoutEffect(() => {
    area.current?.style.setProperty("--focus-x", `${x}%`);
    area.current?.style.setProperty("--focus-y", `${y}%`);
  }, [x, y]);

  function move(next: FocusPoint) {
    if (!disabled && (next.x !== x || next.y !== y)) {
      onChange(next);
    }
  }

  function onPointer(event: PointerEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (event.button === 0 && box.width > 0 && box.height > 0) {
      move({
        x: within(((event.clientX - box.left) / box.width) * 100),
        y: within(((event.clientY - box.top) / box.height) * 100),
      });
    }
  }

  function onKey(event: KeyboardEvent) {
    const by: Partial<Record<string, readonly [number, number]>> = {
      ArrowLeft: [-STEP, 0],
      ArrowRight: [STEP, 0],
      ArrowUp: [0, -STEP],
      ArrowDown: [0, STEP],
    };
    const step = by[event.key];
    if (step !== undefined && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      move({ x: within(x + step[0]), y: within(y + step[1]) });
    }
  }

  return (
    <div className="focus-point">
      <button
        ref={area}
        type="button"
        className="focus-point__area"
        aria-label={areaLabel}
        aria-disabled={disabled || undefined}
        onPointerDown={onPointer}
        onKeyDown={onKey}
      >
        <img className="focus-point__img" src={src} alt="" draggable={false} />
        <span className="focus-point__mark" aria-hidden="true" />
      </button>
      <FieldGroup label={numbersLabel}>
        <div className="focus-point__numbers">
          {(["x", "y"] as const).map((axis) => (
            <NumberInput
              key={axis}
              value={value[axis]}
              min={0}
              max={100}
              disabled={disabled}
              aria-label={axis === "x" ? xLabel : yLabel}
              onChange={(next) => move({ ...value, [axis]: next })}
            />
          ))}
        </div>
      </FieldGroup>
    </div>
  );
}
