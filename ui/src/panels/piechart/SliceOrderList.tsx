import { type DragEvent, useRef, useState } from "react";
import { Hint } from "../../components/Hint";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { List, Row } from "../../components/List";
import { useI18n } from "../../i18n/i18n";
import { useOptionShown } from "../optionFilter";
import "../viz.css";

/**
 * The names the own order shows: the stored ones in their order, then the preview's slices that
 * the list does not name yet, in data order. Names the preview lacks stay, marked as such.
 */
export function orderNames(stored: readonly string[], preview: readonly string[]): string[] {
  return [...stored, ...preview.filter((name) => !stored.includes(name))];
}

/**
 * The characters of a name as the server counts them: code points, so an umlaut or an emoji is
 * one character, not two UTF-16 units.
 */
export function nameChars(name: string): number {
  return [...name].length;
}

/** `names` with the name at `from` moved to `to`; the same list when either lies outside. */
export function moveName(names: readonly string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= names.length || to >= names.length) {
    return [...names];
  }
  const next = [...names];
  const [name] = next.splice(from, 1);
  next.splice(to, 0, name as string);
  return next;
}

/**
 * The pie chart's own order of slices: one row per slice name with a handle to drag it and two
 * buttons that move it a place up or down, so the keyboard reaches every order too. A move
 * stores the whole list as shown; a name the preview lacks can be taken out. The list holds at
 * most `max` names, each at most `maxChars` long, as the server takes them: further slices and
 * longer names are not ordered and keep their place in the data, which the list says.
 */
export function SliceOrderList({
  value,
  preview,
  max,
  maxChars,
  onChange,
}: {
  /** The stored order. */
  value: readonly string[];
  /** The slice names of the preview, in data order; absent without a preview. */
  preview: readonly string[] | undefined;
  /** Names the list may hold. */
  max: number;
  /** Characters a name may have to be ordered. */
  maxChars: number;
  onChange: (names: string[]) => void;
}) {
  const { t } = useI18n();
  const label = t("panels.pie.sliceNames");
  const shown = useOptionShown(label, value);
  const all = orderNames(value, preview ?? []);
  const fitting = all.filter((name) => nameChars(name) <= maxChars);
  // The names that can be ordered, as many as the list may hold; the rest keep their data place.
  const names = fitting.slice(0, max);
  const cut = fitting.length - names.length;
  const tooLong = all.filter((name) => nameChars(name) > maxChars);
  const [dragged, setDragged] = useState<number | null>(null);
  // Where the focus goes after a move: the same button on the moved row, or the other one when
  // the row reached an end; after a removal the next remove button, the list, or its empty line.
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const listRef = useRef<HTMLUListElement>(null);
  const emptyRef = useRef<HTMLParagraphElement>(null);
  const [status, setStatus] = useState("");
  if (!shown) {
    return null;
  }
  const spoken = (name: string) => (name === "" ? t("panels.pie.sliceUnnamed") : name);

  function move(from: number, to: number, focus: "up" | "down" | null) {
    const name = names[from];
    if (name === undefined) return;
    const next = moveName(names, from, to);
    onChange(next);
    setStatus(
      t("panels.pie.sliceMoved", { name: spoken(name), place: to + 1, count: next.length }),
    );
    if (focus === null) return;
    const side = (to === 0 && focus === "up") || (to === next.length - 1 && focus === "down");
    const key = `${name}\n${side ? (focus === "up" ? "down" : "up") : focus}`;
    // After the list is drawn again in its new order.
    requestAnimationFrame(() => buttons.current.get(key)?.focus());
  }

  function remove(name: string) {
    const removable = names.filter((n) => missing(n));
    const at = removable.indexOf(name);
    const after = removable[at + 1] ?? removable[at - 1];
    onChange(names.filter((n) => n !== name));
    setStatus(t("panels.pie.sliceRemoved", { name: spoken(name) }));
    requestAnimationFrame(() => {
      const target = after === undefined ? undefined : buttons.current.get(`${after}\nremove`);
      // With the last name gone and no preview the list gives way to the empty line.
      (target ?? listRef.current ?? emptyRef.current)?.focus();
    });
  }

  function onDrop(event: DragEvent<HTMLLIElement>, to: number) {
    event.preventDefault();
    if (dragged !== null) move(dragged, to, null);
    setDragged(null);
  }

  const known = new Set(preview ?? []);
  function missing(name: string): boolean {
    return preview !== undefined && !known.has(name);
  }
  return (
    // The choice "Your own order" right above names the list; the list carries the name for
    // assistive technology.
    <div data-option="">
      <Hint>{t("panels.pie.sliceNamesHint")}</Hint>
      {all.length === 0 ? (
        <Hint ref={emptyRef} tabIndex={-1}>
          {t("panels.pie.sliceNamesEmpty")}
        </Hint>
      ) : (
        // The list takes the focus when its last removable name is gone.
        <List label={label} ref={listRef} tabIndex={-1}>
          {names.map((name, index) => {
            const gone = missing(name);
            return (
              <Row
                key={name}
                // The dragged row takes the list's quiet tint, never a frame.
                found={dragged === index}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  setDragged(index);
                }}
                onDragEnd={() => setDragged(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => onDrop(event, index)}
                leading={<Icon name="grip" />}
                title={name === "" ? t("panels.pie.sliceUnnamed") : name}
                meta={gone ? t("panels.pie.sliceMissing") : undefined}
                actions={
                  <>
                    <IconButton
                      icon="arrowUp"
                      label={t("panels.pie.sliceUp", { name: spoken(name) })}
                      disabled={index === 0}
                      ref={(element) => {
                        if (element === null) buttons.current.delete(`${name}\nup`);
                        else buttons.current.set(`${name}\nup`, element);
                      }}
                      onClick={() => move(index, index - 1, "up")}
                    />
                    <IconButton
                      icon="arrowDown"
                      label={t("panels.pie.sliceDown", { name: spoken(name) })}
                      disabled={index === names.length - 1}
                      ref={(element) => {
                        if (element === null) buttons.current.delete(`${name}\ndown`);
                        else buttons.current.set(`${name}\ndown`, element);
                      }}
                      onClick={() => move(index, index + 1, "down")}
                    />
                    {gone ? (
                      <IconButton
                        icon="close"
                        label={t("panels.pie.sliceRemove", { name: spoken(name) })}
                        ref={(element) => {
                          if (element === null) buttons.current.delete(`${name}\nremove`);
                          else buttons.current.set(`${name}\nremove`, element);
                        }}
                        onClick={() => remove(name)}
                      />
                    ) : null}
                  </>
                }
              />
            );
          })}
          {tooLong.map((name) => (
            <Row
              key={`long:${name}`}
              title={name}
              meta={t("panels.pie.sliceTooLong", { max: maxChars })}
            />
          ))}
        </List>
      )}
      {cut > 0 ? <Hint>{t("panels.pie.sliceCut", { max, count: cut })}</Hint> : null}
      <p className="visually-hidden" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
