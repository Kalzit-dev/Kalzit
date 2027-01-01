import { createContext, type ReactNode, use } from "react";

const ShownContext = createContext(true);

/**
 * Whether every `Held` around a part shows it. What measures its room takes it again in the
 * render that shows the part, before the first paint: hidden, it had none.
 */
export function useShown(): boolean {
  return use(ShownContext);
}

/**
 * A part of a page out of the layout while what stands above it has not found its height yet, so
 * it shows once, in its place, instead of being pushed down. It is mounted all the while: its own
 * data loads next to that of the parts above, not after it.
 *
 * A part with controls that measure their room as they mount (`SegmentedControl`) has none while
 * hidden: mount that one late instead, or let it follow `useShown` as a list does (`ListArea`). `className` lets a page that sets its parts beside each
 * other where there is room show this one there without waiting.
 */
export function Held({
  until,
  className,
  children,
}: {
  until: boolean;
  className?: string;
  children: ReactNode;
}) {
  const around = useShown();
  return (
    <div className={className === undefined ? "held" : `held ${className}`} hidden={!until}>
      <ShownContext value={around && until}>{children}</ShownContext>
    </div>
  );
}
