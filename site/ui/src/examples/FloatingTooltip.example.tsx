import { type PointerEvent, useRef, useState } from "react";
import {
  FloatingTooltip,
  type FloatingTooltipHandle,
} from "../../../../ui/src/components/FloatingTooltip";
import type { TooltipAnchor } from "../../../../ui/src/lib/tooltipPlace";
import { FLOATING_TEXT } from "./FloatingTooltip.spec";
import type { ExampleProps } from "./types";

/**
 * The page FloatingTooltip: an area like a chart whose tooltip follows the pointer. “Shown” holds
 * it in the middle of the area. The text is for the eyes; a chart says it in its live region.
 */
export default function FloatingTooltipExample({ locale, values }: ExampleProps) {
  const text = FLOATING_TEXT[locale];
  const area = useRef<HTMLDivElement>(null);
  const tooltip = useRef<FloatingTooltipHandle>(null);
  const point = useRef<{ x: number; y: number } | null>(null);
  const [inside, setInside] = useState(false);
  const held = values.shown === "on";

  function anchor(): TooltipAnchor | null {
    const box = area.current?.getBoundingClientRect();
    if (box === undefined) return null;
    const at = point.current ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    return { x: at.x, y: at.y, gapX: 12, gapY: 12 };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    point.current = { x: event.clientX, y: event.clientY };
    setInside(true);
    tooltip.current?.place();
  }

  return (
    <div
      ref={area}
      className="s-pointer-area"
      onPointerMove={move}
      onPointerLeave={() => {
        point.current = null;
        setInside(false);
      }}
    >
      <p>{text.area}</p>
      {inside || held ? (
        <FloatingTooltip ref={tooltip} className="tip" anchor={anchor}>
          <span>{text.value}</span>
        </FloatingTooltip>
      ) : null}
    </div>
  );
}
