/** What a scroll box holds against what a person can see of it. */
export interface Box {
  rule: "empty-scroll" | "bars-side-by-side";
  element: string;
  detail: string;
}

/**
 * Runs in the page. `empty-scroll`: a box scrolls further than anything visible in it reaches, so
 * a person scrolls into nothing (a visually hidden text placed against a box outside its own
 * scroller does that). `bars-side-by-side`: two boxes, one in the other, both show a bar for the
 * same direction, and the bars stand next to each other.
 */
export function measureBoxes(): Box[] {
  const SPARE_PX = 32;
  const BAR_GAP_PX = 28;
  const found: Box[] = [];
  const nameOf = (element: Element) => {
    const one = (e: Element) =>
      `${e.tagName.toLowerCase()}${[...e.classList]
        .slice(0, 2)
        .map((c) => `.${c}`)
        .join("")}`;
    const parent = element.parentElement;
    return parent === null ? one(element) : `${one(parent)} > ${one(element)}`;
  };
  const scrolls = (element: Element, axis: "x" | "y") => {
    const root = element === document.scrollingElement;
    const style = getComputedStyle(element);
    const value = axis === "y" ? style.overflowY : style.overflowX;
    if (root ? value === "hidden" : !/^(auto|scroll|overlay)$/.test(value)) return 0;
    return axis === "y"
      ? element.scrollHeight - element.clientHeight
      : element.scrollWidth - element.clientWidth;
  };
  const hiddenOnPurpose = (element: Element, box: DOMRect) => {
    const style = getComputedStyle(element);
    return (
      style.visibility === "hidden" ||
      style.opacity === "0" ||
      box.width <= 1 ||
      box.height <= 1 ||
      /inset\(50%\)|rect\((0px|1px)/.test(`${style.clipPath} ${style.clip}`)
    );
  };
  const paints = (element: Element) => {
    if (/^(IMG|SVG|CANVAS|INPUT|TEXTAREA|SELECT|IFRAME|VIDEO)$/i.test(element.tagName)) return true;
    const style = getComputedStyle(element);
    if (style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.backgroundImage !== "none")
      return true;
    if (
      ["Top", "Right", "Bottom", "Left"].some(
        (side) => parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0,
      )
    )
      return true;
    return [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
    );
  };
  // What stands in a text area is no element that could be measured.
  const boxes = [document.scrollingElement, ...document.querySelectorAll("body *")].filter(
    (element): element is Element => {
      if (element === null) return false;
      if (element.tagName === "TEXTAREA") return false;
      if (scrolls(element, "y") < 2 && scrolls(element, "x") < 2) return false;
      const box = element.getBoundingClientRect();
      return box.width > 20 && box.height > 20 && getComputedStyle(element).visibility !== "hidden";
    },
  );
  for (const box of boxes) {
    const root = box === document.scrollingElement;
    const frame = root ? new DOMRect(0, 0, innerWidth, innerHeight) : box.getBoundingClientRect();
    let bottom = 0;
    let right = 0;
    let furthest = "";
    const walk = (parent: Element) => {
      for (const child of parent.children) {
        const rect = child.getBoundingClientRect();
        const style = getComputedStyle(child);
        if (style.display === "none" || style.position === "fixed") continue;
        // A bar held at the lower edge has its own place at the end of what scrolls.
        if (style.position === "sticky" && style.bottom !== "auto") {
          bottom = Math.max(
            bottom,
            frame.top + box.scrollHeight - (root ? scrollY : box.scrollTop),
          );
          continue;
        }
        // `display: contents` has no box of its own.
        if (style.display !== "contents" && hiddenOnPurpose(child, rect)) {
          if (rect.bottom > bottom) furthest = nameOf(child);
          continue;
        }
        // The room a virtual list keeps for the rows it does not draw: scrolled there, they come.
        if (paints(child) || /spacer/.test(String(child.className))) {
          bottom = Math.max(bottom, rect.bottom);
          right = Math.max(right, rect.right);
        }
        // What a clipping child holds does not reach past it, but shows up to its edge.
        if (style.overflowX === "visible" || style.overflowY === "visible") {
          walk(child);
        } else if ([...child.querySelectorAll("*")].some(paints)) {
          bottom = Math.max(bottom, rect.bottom);
          right = Math.max(right, rect.right);
        }
      }
    };
    walk(box);
    const seenY = bottom - frame.top + (root ? scrollY : box.scrollTop);
    const seenX = right - frame.left + (root ? scrollX : box.scrollLeft);
    const style = getComputedStyle(box);
    const padY = parseFloat(style.paddingBottom) || 0;
    const padX = parseFloat(style.paddingRight) || 0;
    const report = (axis: string, more: number, empty: number) =>
      found.push({
        rule: "empty-scroll",
        element: nameOf(box),
        detail: `scrolls ${axis} by ${Math.round(more)} px, of which the last ${Math.round(empty)} px show nothing${furthest === "" ? "" : ` (furthest hidden element: ${furthest})`}`,
      });
    const emptyY = box.scrollHeight - seenY - padY;
    const emptyX = box.scrollWidth - seenX - padX;
    if (scrolls(box, "y") >= 2 && emptyY > SPARE_PX) report("down", scrolls(box, "y"), emptyY);
    if (scrolls(box, "x") >= 2 && emptyX > SPARE_PX) report("sideways", scrolls(box, "x"), emptyX);
    if (root || scrolls(box, "y") < 2) continue;
    for (let up = box.parentElement; up !== null; up = up.parentElement) {
      if (up === document.scrollingElement || scrolls(up, "y") < 2) continue;
      const outer = up.getBoundingClientRect();
      if (Math.abs(outer.right - frame.right) <= BAR_GAP_PX) {
        found.push({
          rule: "bars-side-by-side",
          element: `${nameOf(box)} in ${nameOf(up)}`,
          detail: `two bars ${Math.round(Math.abs(outer.right - frame.right))} px apart (${scrolls(box, "y")} px and ${scrolls(up, "y")} px to scroll)`,
        });
      }
      break;
    }
  }
  return found;
}
