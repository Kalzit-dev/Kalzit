import { Link, useMatchRoute, useNavigate, useRouter } from "@tanstack/react-router";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { sizeObserver } from "../lib/quietResizeObserver";
import { PHONE_QUERY } from "../styles/breakpoints";
import { Icon, type IconName } from "./Icon";
import { Select, textOf } from "./Select";

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
  /** An icon before the label; on a phone it gives its room to the words. */
  icon?: IconName | undefined;
  /** A shorter label to see on a phone; the tab is still read out with the whole one. */
  short?: string | undefined;
  /** A count after the label (results, problems): muted digits, never a colored badge. */
  count?: number | string | undefined;
  /** Shown, but it cannot be chosen now; the arrow keys pass over it. */
  disabled?: boolean | undefined;
  /**
   * A divider before this tab: it starts a second group (Alerting: what is used daily, then after
   * the divider the setup of the delivery). Drawn for the eye only; the tabs stay one set.
   */
  divider?: boolean | undefined;
}

/**
 * A tab set: one row of tabs that switch the panel below (`TabPanel`). The chosen tab has a quiet
 * neutral tint and a stronger weight, never an accent line. The arrow keys, Home and End move
 * between the tabs and choose at once; Tab goes on into the panel. On a phone the tabs stay on
 * one line; where they do not fit, the row gives way to one select with the chosen tab that lists
 * them all with their counts (phone audit D1), so no tab is cut or hidden past the edge.
 */
export function Tabs<K extends string>({
  label,
  idBase,
  tabs,
  value,
  onChange,
  size = "medium",
  appearance = "plain",
  showCounts = false,
  panelIdOf,
  asSelect = false,
}: {
  /** The tab set's name for screen readers. */
  label: string;
  /** A unique prefix for the ids that tie each tab to its panel (`useId()`). */
  idBase: string;
  tabs: readonly TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  /** `small` for a pane's or a dialog's tabs inside a dense area (the lower pane, a drawer). */
  size?: "medium" | "small";
  /** `frame`: the tabs share one quiet frame across the whole width, on a page of its own. */
  appearance?: "plain" | "frame";
  /**
   * Where the row becomes a select: the other tabs' counts stay in sight in a line under it, for
   * counts one should know without opening the list (public links that exist).
   */
  showCounts?: boolean;
  /**
   * The id of each tab's panel, for panels that all stay mounted and keep their state, each with
   * `role="tabpanel"` and labelled by its tab (`${idBase}-${key}-tab`). Left out, the tabs share
   * the one `TabPanel`.
   */
  panelIdOf?: ((key: K) => string) | undefined;
  /**
   * One select instead of the row, also on a wide window: for tabs in a `Toolbar` at the step where
   * it has no more room for them. The panels then need a name of their own (`aria-label`).
   */
  asSelect?: boolean | undefined;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const collapsed = useCollapseWhenCut(
    listRef,
    tabs.map((tab) => `${tab.key}:${String(tab.count ?? "")}`).join("|"),
  );
  // Null outside a router (a dialog's tabs in a test): the tab set works without one.
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | null;
  // The chosen tab in the row's view, also when it was chosen from outside (an address). Now,
  // and again after each navigation has rendered: a tab kept in the address changes the
  // location, and the router's scroll restoration (subscribed before any page) then puts back
  // where the row stood for the old address, however late the new location commits.
  useLayoutEffect(() => {
    const reveal = () => {
      const list = listRef.current;
      const tab = document.getElementById(tabId(idBase, value));
      if (list !== null && tab !== null && list.contains(tab)) {
        revealInRow(list, tab);
      }
    };
    reveal();
    return router?.subscribe("onRendered", reveal);
  }, [idBase, value, router]);
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const at = tabs.findIndex((tab) => tab.key === value);
    const open = (index: number) => tabs[index]?.disabled !== true;
    // The next tab that can be chosen in a direction, from (and without) `from`.
    const step = (from: number, by: 1 | -1) => {
      for (let i = 1; i <= tabs.length; i += 1) {
        const index = (from + by * i + tabs.length * i) % tabs.length;
        if (open(index)) return index;
      }
      return undefined;
    };
    let next: number | undefined;
    if (event.key === "ArrowRight") next = step(at, 1);
    if (event.key === "ArrowLeft") next = step(at, -1);
    if (event.key === "Home") next = step(-1, 1);
    if (event.key === "End") next = step(tabs.length, -1);
    const tab = next === undefined ? undefined : tabs[next];
    if (tab === undefined || tab.key === value) {
      if (tab !== undefined) event.preventDefault();
      return;
    }
    event.preventDefault();
    onChange(tab.key);
    document.getElementById(tabId(idBase, tab.key))?.focus();
  }
  const classes = [
    "tabs",
    size === "small" ? "tabs--small" : null,
    appearance === "frame" ? "tabs--frame" : null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  const row = (
    <div
      ref={listRef}
      className={classes}
      role="tablist"
      aria-label={label}
      data-collapsed={collapsed ? "" : undefined}
      onKeyDown={move}
    >
      {tabs.map((tab) => [
        tab.divider === true ? <TabsDivider key={`${tab.key}-divider`} /> : null,
        <button
          key={tab.key}
          type="button"
          role="tab"
          id={tabId(idBase, tab.key)}
          className="tabs__tab"
          aria-selected={tab.key === value}
          aria-controls={panelIdOf === undefined ? panelId(idBase) : panelIdOf(tab.key)}
          tabIndex={tab.key === value ? 0 : -1}
          disabled={tab.disabled === true}
          onClick={() => onChange(tab.key)}
        >
          {tab.icon === undefined ? null : <Icon name={tab.icon} className="tabs__icon" />}
          {tab.short === undefined ? (
            tab.label
          ) : (
            <>
              <span className="tabs__label">{tab.label}</span>
              <span className="tabs__short" aria-hidden="true">
                {tab.short}
              </span>
            </>
          )}
          {/* The space keeps label and count apart in the name ("Fehler 3"); the gap draws it. */}
          {tab.count === undefined ? null : (
            <>
              {" "}
              <span className="tabs__count">{tab.count}</span>
            </>
          )}
        </button>,
      ])}
    </div>
  );
  if (!collapsed && !asSelect) return row;
  return (
    <TabsFit>
      {asSelect ? null : row}
      <TabsSelect
        label={label}
        value={value}
        items={tabs.map((tab) => ({
          key: tab.key,
          label: tab.label,
          count: tab.count,
          disabled: tab.disabled,
        }))}
        onChange={(key) => onChange(key as K)}
      />
      {showCounts ? <TabsCounts tabs={tabs.filter((tab) => tab.key !== value)} /> : null}
    </TabsFit>
  );
}

/**
 * The hidden row and its select in one cell (phone audit D1): the row keeps no height, so in a
 * column with a gap between its blocks the select stands one gap below what comes before, not
 * two (the hidden row would take a gap of its own).
 */
function TabsFit({ children }: { children: ReactNode }) {
  return <div className="tabs-fit">{children}</div>;
}

/** The counts the closed select does not show: "Public link 2 · Snapshot 1". */
function TabsCounts({ tabs }: { tabs: readonly TabItem<string>[] }) {
  const counted = tabs.filter((tab) => tab.count !== undefined);
  if (counted.length === 0) return null;
  return (
    <p className="tabs-counts">
      {counted.map((tab) => `${textOf(tab.label)} ${String(tab.count)}`).join(" · ")}
    </p>
  );
}

export interface TabLinkItem {
  key: string;
  label: ReactNode;
  /** The page it opens: a path of the app, with `$name` parts filled from `params`. */
  to: string;
  params?: Record<string, string> | undefined;
  /** A count after the label: muted digits, never a colored badge. */
  count?: number | string | undefined;
  /** A divider before this tab: it starts a second group (see `TabItem.divider`). */
  divider?: boolean | undefined;
}

/**
 * Tabs that are pages: a named navigation of links in the tab look, the current page marked
 * `aria-current="page"` with the same quiet tint and weight as a chosen tab. Each tab is a link
 * with its own address (Tab moves between them, as between links); for views inside one page
 * use `Tabs`.
 */
export function TabLinks({
  label,
  items,
  exact = true,
  size = "medium",
  className,
}: {
  /** The navigation's name for screen readers. */
  label: string;
  items: readonly TabLinkItem[];
  /** Current only on its own address (default), or also on the pages below it. */
  exact?: boolean;
  size?: "medium" | "small";
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
}) {
  const classes = ["tabs", size === "small" ? "tabs--small" : null, className ?? null]
    .filter((part) => part !== null)
    .join(" ");
  const listRef = useRef<HTMLElement>(null);
  const collapsed = useCollapseWhenCut(
    listRef,
    items.map((item) => `${item.key}:${String(item.count ?? "")}`).join("|"),
  );
  const matchRoute = useMatchRoute();
  const navigate = useNavigate();
  // The tab of the current page; where the pages below one tab also count (`exact` off), the
  // most specific match: the longest address that matches wins over a tab above it.
  const current = items
    .filter(
      (item) => matchRoute({ to: item.to, params: item.params ?? {}, fuzzy: !exact }) !== false,
    )
    .reduce<TabLinkItem | undefined>(
      (best, item) => (best === undefined || item.to.length > best.to.length ? item : best),
      undefined,
    );
  const row = (
    <nav
      ref={listRef}
      className={classes}
      aria-label={label}
      data-collapsed={collapsed ? "" : undefined}
    >
      {items.map((item) => [
        item.divider === true ? <TabsDivider key={`${item.key}-divider`} /> : null,
        <Link
          key={item.key}
          to={item.to}
          params={item.params ?? {}}
          className="tabs__tab"
          activeOptions={{ exact, includeSearch: false }}
        >
          {item.label}
          {item.count === undefined ? null : (
            <>
              {" "}
              <span className="tabs__count">{item.count}</span>
            </>
          )}
        </Link>,
      ])}
    </nav>
  );
  if (!collapsed) return row;
  return (
    <TabsFit>
      {row}
      <TabsSelect
        label={label}
        value={current?.key ?? ""}
        items={items}
        onChange={(key) => {
          const item = items.find((entry) => entry.key === key);
          if (item !== undefined) {
            void navigate({ to: item.to, params: item.params ?? {} });
          }
        }}
      />
    </TabsFit>
  );
}

export interface TabsSelectItem {
  key: string;
  label: ReactNode;
  count?: number | string | undefined;
  disabled?: boolean | undefined;
}

/**
 * The row of tabs as one select (phone audit D1): the chosen tab shows, the list holds every tab
 * with its count. It takes the row's name, so a screen reader hears the same set.
 */
function TabsSelect({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: readonly TabsSelectItem[];
  onChange: (key: string) => void;
}) {
  return (
    <div className="tabs-select">
      <Select aria-label={label} value={value} onChange={onChange}>
        {value === "" ? <option value="" label={label} hidden /> : null}
        {items.map((item) => (
          <option key={item.key} value={item.key} disabled={item.disabled === true}>
            {item.count === undefined
              ? textOf(item.label)
              : `${textOf(item.label)} (${String(item.count)})`}
          </option>
        ))}
      </Select>
    </div>
  );
}

/**
 * Whether a tab of `row` reaches past what a person sees of it: its own box, the boxes around it
 * that clip sideways, and the window.
 */
function tabsCut(row: HTMLElement): boolean {
  if (row.scrollWidth > row.clientWidth + 1) {
    return true;
  }
  const rect = row.getBoundingClientRect();
  let left = Math.max(0, rect.left);
  let right = Math.min(document.documentElement.clientWidth || window.innerWidth, rect.right);
  for (let up = row.parentElement; up !== null && up !== document.body; up = up.parentElement) {
    if (getComputedStyle(up).overflowX === "visible") {
      continue;
    }
    const box = up.getBoundingClientRect();
    left = Math.max(left, box.left + up.clientLeft);
    right = Math.min(right, box.left + up.clientLeft + up.clientWidth);
  }
  return [...row.children].some((tab) => {
    const box = tab.getBoundingClientRect();
    return box.width > 0 && (box.left < left - 1 || box.right > right + 1);
  });
}

/**
 * Whether a row of tabs is cut on a phone: its tabs on one line need more room than a person sees
 * of the row. The row stays in the layout while it is a select (`data-collapsed` hides it but keeps its
 * width), so it is measured the same way both times and turns back into tabs once they fit:
 * when the window turns, the row's or a tab's size or the fonts change, or the tabs change.
 */
export function useCollapseWhenCut(rowRef: RefObject<HTMLElement | null>, key: string): boolean {
  const [collapsed, setCollapsed] = useState(false);
  // The row itself, followed after every render: a page that shows its tabs only once its data
  // arrived mounts the row later than the hook.
  const [row, setRow] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (rowRef.current !== row) {
      setRow(rowRef.current);
    }
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: other tabs are measured anew
  useLayoutEffect(() => {
    if (row === null || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const phone = window.matchMedia(PHONE_QUERY);
    const check = () => {
      setCollapsed(phone.matches && tabsCut(row));
    };
    check();
    const observer = typeof ResizeObserver === "undefined" ? undefined : sizeObserver(check);
    observer?.observe(row);
    // The tabs too: a tab that grows (its font arrives, its count changes) leaves the row's own
    // size as it was, and the row was then left cut until the next resize.
    for (const tab of row.children) {
      observer?.observe(tab);
    }
    phone.addEventListener("change", check);
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    fonts?.addEventListener("loadingdone", check);
    return () => {
      observer?.disconnect();
      phone.removeEventListener("change", check);
      fonts?.removeEventListener("loadingdone", check);
    };
  }, [row, key]);
  return collapsed;
}

/** A thin neutral line between two groups of tabs, for the eye only. */
function TabsDivider() {
  return <span className="tabs__divider" aria-hidden="true" />;
}

/**
 * For a row of tabs drawn by hand (`.tabs` with `.tabs__tab` inside): the same behaviour as
 * `Tabs` on a phone. Spread `row` on the row and put `select` right after it; where the tabs do
 * not fit on a phone, the row gives way to the select (phone audit D1).
 */
export function useTabsFit<E extends HTMLElement = HTMLDivElement>({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: readonly TabsSelectItem[];
  onChange: (key: string) => void;
}): {
  row: { ref: RefObject<E | null>; "data-collapsed": "" | undefined };
  select: ReactNode;
} {
  const ref = useRef<E>(null);
  const collapsed = useCollapseWhenCut(
    ref,
    items.map((item) => `${item.key}:${String(item.count ?? "")}`).join("|"),
  );
  return {
    row: { ref, "data-collapsed": collapsed ? "" : undefined },
    select: collapsed ? (
      <TabsSelect label={label} value={value} items={items} onChange={onChange} />
    ) : null,
  };
}

/** The panel of the chosen tab of a `Tabs` with the same `idBase`. */
export function TabPanel({
  idBase,
  value,
  label,
  children,
}: {
  idBase: string;
  value: string;
  /** Its name where the tabs are always a select (`asSelect`): no tab is there to name it. */
  label?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={panelId(idBase)}
      {...(label === undefined
        ? { "aria-labelledby": tabId(idBase, value) }
        : { "aria-label": label })}
    >
      {children}
    </div>
  );
}

/**
 * Scrolls a row that scrolls sideways just enough to show the tab whole; a row that fits, or a
 * tab already in view, stays as it is. Only the row moves, never the page.
 */
export function revealInRow(list: HTMLElement, tab: HTMLElement): void {
  if (list.scrollWidth <= list.clientWidth) {
    return;
  }
  const row = list.getBoundingClientRect();
  const box = tab.getBoundingClientRect();
  if (box.left < row.left) {
    list.scrollLeft -= row.left - box.left;
  } else if (box.right > row.right) {
    list.scrollLeft += box.right - row.right;
  }
}

function tabId(idBase: string, key: string): string {
  return `${idBase}-${key}-tab`;
}

function panelId(idBase: string): string {
  return `${idBase}-panel`;
}
