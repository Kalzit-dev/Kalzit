import { type DragEvent, useRef, useState } from "react";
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
 * stores the whole list as shown; a name the preview lacks can be taken out.
 */
export function SliceOrderList({
  value,
  preview,
  max,
  onChange,
}: {
  /** The stored order. */
  value: readonly string[];
  /** The slice names of the preview, in data order; absent without a preview. */
  preview: readonly string[] | undefined;
  /** Names the list may hold. */
  max: number;
  onChange: (names: string[]) => void;
}) {
  const { t } = useI18n();
  const label = t("panels.pie.sliceNames");
  const shown = useOptionShown(label, value);
  const names = orderNames(value, preview ?? []);
  const [dragged, setDragged] = useState<number | null>(null);
  // Where the focus goes after a move: the same button on the moved row, or the other one when
  // the row reached an end.
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const [status, setStatus] = useState("");
  if (!shown) {
    return null;
  }

  function move(from: number, to: number, focus: "up" | "down" | null) {
    const name = names[from];
    if (name === undefined) return;
    const next = moveName(names, from, to).slice(0, max);
    onChange(next);
    setStatus(t("panels.pie.sliceMoved", { name, place: to + 1, count: next.length }));
    if (focus === null) return;
    const side = (to === 0 && focus === "up") || (to === next.length - 1 && focus === "down");
    const key = `${name}\n${side ? (focus === "up" ? "down" : "up") : focus}`;
    // After the list is drawn again in its new order.
    requestAnimationFrame(() => buttons.current.get(key)?.focus());
  }

  function onDrop(event: DragEvent<HTMLLIElement>, to: number) {
    event.preventDefault();
    if (dragged !== null) move(dragged, to, null);
    setDragged(null);
  }

  const known = new Set(preview ?? []);
  return (
    <div className="field slice-order" data-option="">
      <span className="field__label">{label}</span>
      <p className="field__hint">{t("panels.pie.sliceNamesHint")}</p>
      {names.length === 0 ? (
        <p className="field__hint">{t("panels.pie.sliceNamesEmpty")}</p>
      ) : (
        <List label={label} className="slice-order__list">
          {names.map((name, index) => {
            const missing = preview !== undefined && !known.has(name);
            return (
              <Row
                key={name}
                className={
                  dragged === index
                    ? "slice-order__row slice-order__row--dragged"
                    : "slice-order__row"
                }
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  setDragged(index);
                }}
                onDragEnd={() => setDragged(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => onDrop(event, index)}
                leading={<Icon name="grip" className="slice-order__grip" />}
                title={name === "" ? t("panels.pie.sliceUnnamed") : name}
                meta={missing ? t("panels.pie.sliceMissing") : undefined}
                actions={
                  <>
                    <IconButton
                      icon="arrowUp"
                      label={t("panels.pie.sliceUp", { name })}
                      disabled={index === 0}
                      ref={(element) => {
                        if (element === null) buttons.current.delete(`${name}\nup`);
                        else buttons.current.set(`${name}\nup`, element);
                      }}
                      onClick={() => move(index, index - 1, "up")}
                    />
                    <IconButton
                      icon="arrowDown"
                      label={t("panels.pie.sliceDown", { name })}
                      disabled={index === names.length - 1}
                      ref={(element) => {
                        if (element === null) buttons.current.delete(`${name}\ndown`);
                        else buttons.current.set(`${name}\ndown`, element);
                      }}
                      onClick={() => move(index, index + 1, "down")}
                    />
                    {missing ? (
                      <IconButton
                        icon="close"
                        label={t("panels.pie.sliceRemove", { name })}
                        onClick={() => onChange(names.filter((n) => n !== name))}
                      />
                    ) : null}
                  </>
                }
              />
            );
          })}
        </List>
      )}
      <p className="visually-hidden" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
