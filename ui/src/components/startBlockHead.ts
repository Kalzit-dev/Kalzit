import { createContext } from "react";

/**
 * The place in a `StartBlock`'s title line where a list inside it puts its "All 5" while there is
 * no room for a line below its rows (FitList.tsx). Null outside a block, and until it is drawn.
 */
export const StartBlockHead = createContext<HTMLElement | null>(null);
