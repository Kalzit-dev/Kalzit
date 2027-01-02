import { type KeyboardEvent, type ReactNode, use, useLayoutEffect, useRef, useState } from "react";
import { PHONE_QUERY } from "../styles/breakpoints";
import { describedBy, FieldContext } from "./Field";
import { Icon, type IconName } from "./Icon";
import { WithTooltip } from "./IconButton";
import { Select, textOf } from "./Select";
import "./segmented.css";

export interface SegmentedOption<V extends string> {
  value: V;
  label: ReactNode;
  /** An icon before the words; a part of an icon alone has it as its `label`, with a `name`. */
  icon?: IconName | undefined;
  /** One part that cannot be chosen; the others still can. */
  disabled?: boolean | undefined;
  /**
   * The part's name where its label is only an icon or says less than the value (a count after
   * a word needs none); also its tooltip, the kit's (`WithTooltip`), never a native title.
   */
  name?: string | undefined;
}

/**
 * A choice of a few values that applies at once (segmented.css): one row of parts, the chosen one
 * with a quiet fill and weight, never the accent. A `radiogroup` of radio buttons: the arrow keys
 * move and choose, Tab leaves the group. Where the row is wider than the room it stands in, the
 * parts become a full-width list, one under the other, instead of wrapping into a grid with an
 * empty cell; on a phone they become one select with the chosen part instead (phone audit D1),
 * which takes no more room than one control. Name it with `label` or `labelledBy`; in a
 * `SettingRow` or a `Field` that names it, help, state and error reach the group and its select.
 */
export function SegmentedControl<V extends string>({
  label,
  labelledBy,
  value,
  options,
  onChange,
  disabled = false,
  size = "medium",
  className,
  "aria-describedby": ownDescription,
  "aria-invalid": ownInvalid,
}: {
  /** The group's name for screen readers, where no visible label names it. */
  label?: string | undefined;
  /** The id of the visible label that names the group. */
  labelledBy?: string | undefined;
  value: V;
  options: readonly SegmentedOption<V>[];
  onChange: (value: V) => void;
  /** A value that cannot be changed here: shown, but not chosen. */
  disabled?: boolean | undefined;
  /** `small` for a dense toolbar or a panel's own controls (the graph's view and filters). */
  size?: "medium" | "small";
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
  /** Further texts that describe it, after those of the row or field around it. */
  "aria-describedby"?: string | undefined;
  /** The value was refused; the row or field around it says so by itself. */
  "aria-invalid"?: true | undefined;
}) {
  const field = use(FieldContext);
  const described = describedBy(field, ownDescription);
  const invalid = ownInvalid ?? field?.["aria-invalid"];
  // A label's `htmlFor` cannot name a group of buttons, so the row's label is pointed at.
  const names = labelledBy ?? (label === undefined ? field?.labelId : undefined);
  const groupRef = useRef<HTMLDivElement>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = options.findIndex((option) => option.value === value);
  // The part reached with Tab: the chosen one while it can be chosen, else the first that can
  // (a disabled button takes no focus, and the group would have no tab stop at all).
  const tabStop =
    chosen >= 0 && options[chosen]?.disabled !== true
      ? chosen
      : Math.max(
          0,
          options.findIndex((o) => o.disabled !== true),
        );
  // Keyed on the values, not the array: callers pass their options inline, a new array per render.
  // The chosen value is in the key too: the chosen part is drawn heavier, so a choice can widen
  // the row without its cell changing size.
  const narrow = useStackWhenNarrow(
    groupRef,
    JSON.stringify([value, options.map((option) => option.value)]),
  );

  function move(from: number, step: 1 | -1) {
    for (let i = 1; i <= options.length; i += 1) {
      const at = (from + step * i + options.length * i) % options.length;
      const option = options[at];
      if (option !== undefined && option.disabled !== true) {
        refs.current[at]?.focus();
        if (option.value !== value) {
          onChange(option.value);
        }
        return;
      }
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      move(index, 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      move(index, -1);
    }
  }

  const group = (
    <div
      ref={groupRef}
      className={[
        "segmented-control",
        size === "small" ? "segmented-control--small" : null,
        className ?? null,
      ]
        .filter((part) => part !== null)
        .join(" ")}
      role="radiogroup"
      aria-label={label}
      aria-labelledby={names}
      aria-describedby={described}
      aria-invalid={invalid}
      aria-disabled={disabled ? true : undefined}
      data-collapsed={narrow === "phone" ? "" : undefined}
    >
      {options.map((option, index) => {
        const radio = (
          // biome-ignore lint/a11y/useSemanticElements: radio buttons as buttons, so a choice applies at once
          <button
            key={option.value}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            className="segmented-control__option"
            aria-checked={option.value === value}
            aria-label={option.name}
            tabIndex={index === tabStop ? 0 : -1}
            disabled={disabled || option.disabled === true}
            onClick={() => {
              if (option.value !== value) {
                onChange(option.value);
              }
            }}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {option.icon === undefined ? null : <Icon name={option.icon} />}
            {typeof option.label === "string" ? (
              <span className="segmented-control__text" data-text={option.label}>
                {option.label}
              </span>
            ) : (
              option.label
            )}
          </button>
        );
        return option.name === undefined ? (
          radio
        ) : (
          <WithTooltip key={option.value} label={option.name} align="start">
            {radio}
          </WithTooltip>
        );
      })}
    </div>
  );
  // One cell for the group and the select a phone shows instead (segmented.css): no box of its
  // own while the group shows, the select below the hidden group while it does not fit.
  return (
    <div className="segmented-fit" data-collapsed={narrow === "phone" ? "" : undefined}>
      {group}
      {narrow !== "phone" ? null : (
        <div className="segmented-select">
          <Select
            value={value}
            disabled={disabled}
            aria-label={label}
            aria-labelledby={names}
            aria-describedby={ownDescription}
            aria-invalid={invalid}
            onChange={(next) => onChange(next as V)}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled === true}>
                {option.name ?? textOf(option.label)}
              </option>
            ))}
          </Select>
        </div>
      )}
    </div>
  );
}

/** The inner width of an element: its content box, without padding. */
function roomOf(element: HTMLElement): number {
  const style = getComputedStyle(element);
  const padding =
    (Number.parseFloat(style.paddingInlineStart) || 0) +
    (Number.parseFloat(style.paddingInlineEnd) || 0);
  return element.clientWidth - padding;
}

/**
 * Marks the group `data-stacked` while its row is wider than the room in its parent. The row's
 * own width is measured as a row each time (the mark taken off for the reading), so the group
 * goes back to a row as soon as there is room again. Measured when the parent's size or the
 * loaded fonts change, and when the options change.
 *
 * The room is the whole content width of the cell around the control (the parent of its
 * `segmented-fit` wrapper), so that cell must be the control's own: a
 * wrapper or grid cell with nothing else beside the group, which may shrink (`min-width: 0` in a
 * flex or grid row). A sibling beside it in the same parent would take room the check does not
 * see; in development that is reported in the console.
 */
function useStackWhenNarrow(
  groupRef: { current: HTMLDivElement | null },
  optionsKey: string,
): "row" | "stacked" | "phone" {
  const [narrow, setNarrow] = useState<"row" | "stacked" | "phone">("row");
  // biome-ignore lint/correctness/useExhaustiveDependencies: new options are measured anew
  useLayoutEffect(() => {
    const group = groupRef.current;
    const fit = group?.parentElement;
    const parent = fit?.parentElement;
    if (group === null || group === undefined || fit == null || parent == null) {
      return;
    }
    const others = [...parent.children].filter((child) => child !== fit);
    if (import.meta.env.DEV && others.length > 0) {
      // biome-ignore lint/suspicious/noConsole: a note for developers only, never in a build
      console.warn(
        "SegmentedControl: its parent holds other elements too; wrap it in a cell of its own, so its width check sees the room it really has.",
        parent,
      );
    }
    const phone = typeof window.matchMedia === "function" ? window.matchMedia(PHONE_QUERY) : null;
    const check = () => {
      group.removeAttribute("data-stacked");
      // The row's own width, read at its natural size: a cell that squeezes the group would
      // otherwise hide the parts it cuts off.
      const width = group.style.width;
      group.style.width = "max-content";
      const row = group.getBoundingClientRect().width;
      group.style.width = width;
      const cut = row > roomOf(parent) + 0.5;
      if (cut) {
        group.setAttribute("data-stacked", "");
      }
      setNarrow(!cut ? "row" : phone?.matches === true ? "phone" : "stacked");
    };
    check();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(check);
    // From the next frame on: the control may arrive in a render that runs while sizes are being
    // delivered (a query editor that loads into a measured panel), and a box observed then is a
    // "ResizeObserver loop". The first report reads the size of that frame, so nothing is lost.
    const frame = requestAnimationFrame(() => observer?.observe(parent));
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    fonts?.addEventListener("loadingdone", check);
    phone?.addEventListener("change", check);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      fonts?.removeEventListener("loadingdone", check);
      phone?.removeEventListener("change", check);
    };
  }, [groupRef, optionsKey]);
  return narrow;
}
