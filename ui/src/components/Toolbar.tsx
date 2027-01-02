import {
  Children,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { sizeObserver } from "../lib/quietResizeObserver";
import { focusables } from "./focus";
import type { MenuEntry } from "./Menu";
import { ToolbarMenu } from "./ToolbarMenu";
import { nextLevel, SLACK_PX } from "./toolbarSteps";
import "./toolbar.css";

export interface ToolbarItemProps {
  /**
   * The step from which it leaves the row, 1 first. With a `menuEntry` it is then in "More";
   * without one it is gone (a note that stands elsewhere too).
   */
  fold?: number | undefined;
  /** Its entry in "More", under the same name: a `checkbox` for a button that is on or off. */
  menuEntry?: MenuEntry | undefined;
  /** The step from which it is short; `children` is then a function that is told so. */
  shortFrom?: number | undefined;
  /** It may be cut when nothing is left to fold (a select with a long name). */
  shrink?: boolean | undefined;
  /** One control; as a function, with the short word or the icon alone while `short`. */
  children: ReactNode | ((short: boolean) => ReactNode);
}

export interface ToolbarGroupProps {
  /** `end` stands at the end of the row; the free room is between the start and the end. */
  align?: "start" | "end" | undefined;
  /** Names only this part of the row (tabs and a select beside it are not of the group). */
  label?: string | undefined;
  /** `ToolbarItem`s; anything else is an item that never folds. */
  children: ReactNode;
}

/** One control of a `Toolbar` and when it folds. The toolbar reads its props and draws it. */
export function ToolbarItem({ children }: ToolbarItemProps) {
  return typeof children === "function" ? children(false) : children;
}

/** Controls of a `Toolbar` that stand together, at its start or its end. */
export function ToolbarGroup({ children }: ToolbarGroupProps) {
  return children;
}

/** A hairline between two kinds of controls of a toolbar. */
export function ToolbarDivider() {
  return <span className="toolbar-row__divider" aria-hidden="true" />;
}

/** The children in a list, those in fragments too, each with a key of its own. */
function flat(children: ReactNode, prefix = ""): { key: string; node: ReactNode }[] {
  return Children.toArray(children).flatMap((node, index) => {
    const key = `${prefix}${isValidElement(node) ? (node.key ?? index) : index}`;
    return isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment
      ? flat(node.props.children, `${key}/`)
      : [{ key, node }];
  });
}

const isGroup = (node: ReactNode): node is ReactElement<ToolbarGroupProps> =>
  isValidElement(node) && node.type === ToolbarGroup;
const isItem = (node: ReactNode): node is ReactElement<ToolbarItemProps> =>
  isValidElement(node) && node.type === ToolbarItem;

/** The control that had the focus before the row changed, and where it stood. */
interface Held {
  element: Element;
  /** The item it is part of ("More" is none), and which of the item's controls it is. */
  item: string | undefined;
  at: number;
  /** The step "More" began with. */
  fold: number | undefined;
}

const widthOf = (element: Element) => element.getBoundingClientRect().width;
const spills = (element: Element) => element.scrollWidth > element.clientWidth + 1;

/**
 * A row of controls that always stays one line (board Explore091, K2): where it gets narrow its
 * items fold step by step, in the order their `fold` and `shortFrom` say, some into shorter words
 * and some into one "More" menu, and come back when there is room. "More" stands where the first
 * of them stood. Only when nothing is left to fold is an item with `shrink` cut, and at last the
 * row wraps, so nothing is ever out of reach.
 *
 * It is a named group and no `role="toolbar"`: that role promises one tab stop and the arrow keys,
 * which selects and tabs in the row need themselves. Every control keeps its own tab stop, in the
 * order it shows. `label` names the whole row; where only a part of it is the group, that
 * `ToolbarGroup` has the label instead.
 */
export function Toolbar({
  label,
  moreLabel,
  onLevelChange,
  children,
}: {
  /** Names the group, where its controls belong together. */
  label?: string | undefined;
  /** The name of the menu that takes the folded items. */
  moreLabel: string;
  /** Told the step the row is at (0: everything shows), for what then stands outside of it. */
  onLevelChange?: ((level: number) => void) | undefined;
  /** `ToolbarGroup`s, directly or in a fragment. */
  children: ReactNode;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const known = useRef(new Map<number, number>());
  const knownFor = useRef("");
  const held = useRef<Held | null>(null);
  const [wanted, setWanted] = useState(0);

  const groups = flat(children).map(({ key, node }) => {
    const props: ToolbarGroupProps = isGroup(node) ? node.props : { children: node };
    const { align = "start", label: name, children: inner } = props;
    return {
      key,
      align,
      name,
      items: flat(inner).map((item) => ({
        key: item.key,
        ...(isItem(item.node) ? item.node.props : { children: item.node }),
      })) as (ToolbarItemProps & { key: string })[],
    };
  });
  const items = groups.flatMap((group) => group.items);
  const last = Math.max(0, ...items.flatMap((item) => [item.fold ?? 0, item.shortFrom ?? 0]));
  const level = Math.min(wanted, last);
  const isFolded = (item: ToolbarItemProps) => item.fold !== undefined && level >= item.fold;
  const inMenu = items.filter((item) => isFolded(item) && item.menuEntry !== undefined);
  const entries = inMenu.flatMap((item) => (item.menuEntry === undefined ? [] : [item.menuEntry]));
  // Other items than before: what was measured of the row says nothing any more.
  const kinds = groups
    .map((group) => group.items.map((item) => `${item.key}:${item.fold}:${item.shortFrom}`))
    .join("|");

  const fitRow = useEffectEvent(() => {
    const bar = barRef.current;
    const available = bar === null ? 0 : widthOf(bar);
    // Not shown, or not laid out at all (a test without a browser).
    if (bar === null || available === 0) {
      return;
    }
    if (knownFor.current !== kinds) {
      knownFor.current = kinds;
      known.current.clear();
    }
    delete bar.dataset.tight;
    // In one line at its natural width for the reading; it is back before anything is drawn.
    bar.dataset.measure = "";
    const needed = widthOf(bar);
    delete bar.dataset.measure;
    const next = nextLevel({ available, needed, level, last, known: known.current });
    if (next !== level) {
      const active = document.activeElement;
      if (held.current === null && active !== null && bar.contains(active)) {
        const item = active.closest<HTMLElement>("[data-item]");
        held.current = {
          element: active,
          item: item?.dataset.item,
          at: item === null ? 0 : focusables(item).indexOf(active as HTMLElement),
          fold: inMenu[0]?.fold,
        };
      }
      setWanted(next);
      return;
    }
    if (needed > available + SLACK_PX) {
      bar.dataset.tight = "cut";
      // A group with too little room spills over the next one without widening the row.
      if ([bar, ...bar.children].some(spills)) bar.dataset.tight = "wrap";
    }
    keepFocus(bar);
  });

  /**
   * The control with the focus is gone. Its item is still in the row where only its short form is
   * another element; else it folded away, or "More" went: the focus goes where it went.
   */
  function keepFocus(bar: HTMLElement) {
    const gone = held.current;
    held.current = null;
    if (
      gone === null ||
      gone.element.isConnected ||
      (document.activeElement !== document.body && document.activeElement !== null)
    ) {
      return;
    }
    const same = [...bar.querySelectorAll<HTMLElement>("[data-item]")]
      .filter((item) => item.dataset.item === gone.item)
      .flatMap(focusables);
    const places = bar.querySelectorAll(`.toolbar-row__more, [data-fold="${gone.fold}"]`);
    const target =
      same[gone.at] ?? same[0] ?? [...places].flatMap(focusables)[0] ?? focusables(bar)[0];
    target?.focus();
  }

  // After every render: another word, a count or a new control changes what fits. It settles
  // before the row is drawn, one step per round.
  useLayoutEffect(() => {
    fitRow();
  });

  const report = useEffectEvent((at: number) => onLevelChange?.(at));
  useLayoutEffect(() => {
    report(level);
  }, [level]);

  // The row's own width, and that of its groups (a font that arrives late). Folded in the next
  // frame: sizes changed while they are being reported would be a "ResizeObserver loop".
  const groupCount = groups.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new group is observed as well
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (bar === null || typeof ResizeObserver === "undefined") {
      return;
    }
    let frame = 0;
    const observer = sizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitRow());
    });
    for (const element of [bar, ...bar.children]) observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [groupCount]);

  return (
    <div
      ref={barRef}
      className="toolbar-row"
      {...(label === undefined ? {} : { role: "group", "aria-label": label })}
    >
      {groups.map((group) => (
        <div
          key={group.key}
          className={`toolbar-row__group toolbar-row__group--${group.align}`}
          {...(group.name === undefined ? {} : { role: "group", "aria-label": group.name })}
        >
          {group.items.map((item) => {
            if (item === inMenu[0]) {
              return (
                <div key="more" className="toolbar-row__item toolbar-row__more">
                  <ToolbarMenu label={moreLabel} icon="more" entries={entries} />
                </div>
              );
            }
            if (isFolded(item)) {
              return null;
            }
            const { shortFrom, shrink, children: control } = item;
            return (
              <div
                key={item.key}
                className={
                  shrink === true
                    ? "toolbar-row__item toolbar-row__item--shrink"
                    : "toolbar-row__item"
                }
                data-item={`${group.key}:${item.key}`}
                data-fold={item.fold}
              >
                {typeof control === "function"
                  ? control(shortFrom !== undefined && level >= shortFrom)
                  : control}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
