import { useId, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { ComboboxField, ComboboxList } from "../../components/Combobox";
import { Field, Input } from "../../components/Field";
import { Hint } from "../../components/Hint";
import { Icon } from "../../components/Icon";
import { Tag } from "../../components/Tag";
import { type ComboboxOption, useCombobox } from "../../components/useCombobox";
import { ValueButton } from "../../components/ValueButton";
import { type MessageKey, useI18n } from "../../i18n/i18n";
import { isComposingKey } from "../../lib/ime";
import {
  CALC_GROUP_ORDER,
  CALC_GROUPS,
  type Calc,
  MAX_CALCS,
  PERCENTILE,
  percentileOf,
} from "../calcs";
import { useOptionShown } from "../optionFilter";
import { calcLabel } from "./Legend";

/** One entry of the picker: a calculation, or "Percentile…", which asks for its number. */
interface Entry extends ComboboxOption {
  calc: Calc | "percentile";
}

/**
 * The legend's values as chips with a picker in four groups (ParityEditors board, frame 3):
 * "Häufig", "Verlauf", "Verteilung", "Anzahl", and three more folded below. A search over names
 * and explanations, one line of explanation per value, several picks with the list staying open
 * (Enter picks, Escape closes). "Percentile…" asks for a number from 1 to 99 and adds it as a
 * chip such as "p95". At most six values; chips are ordered by dragging, or with Alt and the
 * arrow keys.
 */
export function LegendValuesField({
  values,
  onChange,
}: {
  values: readonly Calc[];
  onChange: (values: Calc[]) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [more, setMore] = useState(false);
  const [askPercentile, setAskPercentile] = useState(false);
  const [percent, setPercent] = useState("95");
  const dragged = useRef<number | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const shown = useOptionShown(t("panels.legend.values"), values.length === 0 ? undefined : values);
  const full = values.length >= MAX_CALCS;

  const name = (calc: Calc | "percentile") =>
    calc === "percentile"
      ? t("panels.calc.percentileEntry")
      : percentileOf(calc) === null
        ? t(`panels.calc.${calc}` as MessageKey)
        : calcLabel(t, calc);
  const explain = (calc: Calc | "percentile") => t(`panels.calcHint.${calc}` as MessageKey);
  const query = search.trim().toLocaleLowerCase();
  const matches = (calc: Calc | "percentile") =>
    query === "" ||
    name(calc).toLocaleLowerCase().includes(query) ||
    explain(calc).toLocaleLowerCase().includes(query) ||
    calc.toLocaleLowerCase().includes(query);
  const groups = CALC_GROUP_ORDER.filter((g) => g !== "more" || more || query !== "");
  const chosen = (calc: Calc | "percentile") =>
    calc === "percentile" ? values.some((v) => percentileOf(v) !== null) : values.includes(calc);

  const toggle = (calc: Calc) => {
    if (values.includes(calc)) {
      onChange(values.filter((v) => v !== calc));
    } else if (!full) {
      onChange([...values, calc]);
    }
  };
  const combobox = useCombobox<Entry>({
    groups: groups.map((group) => ({
      key: group,
      heading: t(`panels.calcGroup.${group}`),
      options: (CALC_GROUPS[group] as readonly (Calc | "percentile")[])
        .filter(matches)
        .map((calc) => ({
          key: calc,
          calc,
          chosen: chosen(calc),
          disabled: full && !chosen(calc) && calc !== "percentile",
        })),
    })),
    onChoose: ({ calc }) => {
      if (calc === "percentile") {
        setAskPercentile(true);
      } else {
        toggle(calc);
      }
    },
    search,
  });
  if (!shown) return null;
  const move = (from: number, to: number) => {
    if (to < 0 || to >= values.length || from === to) return;
    const next = [...values];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item as Calc);
    onChange(next);
  };
  const addPercentile = () => {
    const n = Number(percent);
    if (!Number.isInteger(n) || n < PERCENTILE.min || n > PERCENTILE.max) return;
    const calc = `p${n}` as Calc;
    if (!values.includes(calc) && !full) onChange([...values, calc]);
    setAskPercentile(false);
  };
  const percentInvalid =
    !/^\d+$/.test(percent) || Number(percent) < PERCENTILE.min || Number(percent) > PERCENTILE.max;

  return (
    <div className="option-field" data-option="">
      <Field label={t("panels.legend.values")} id={id} className="legend-values" readOnlyValue>
        <Hint id={`${id}-hint`}>{t("panels.legend.valuesHint")}</Hint>
        <span className="visually-hidden" id={`${id}-move`}>
          {t("panels.legend.moveHint")}
        </span>
        <ul className="legend-values__chips" aria-labelledby={`${id}-label`}>
          {values.map((calc, index) => (
            <li
              key={calc}
              className="legend-values__chip"
              draggable
              onDragStart={() => {
                dragged.current = index;
              }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged.current !== null) move(dragged.current, index);
                dragged.current = null;
              }}
            >
              <Tag
                removeLabel={t("panels.legend.removeValue", { value: name(calc) })}
                onRemove={() => onChange(values.filter((v) => v !== calc))}
              >
                <ValueButton
                  title={explain(percentileOf(calc) === null ? calc : "percentile")}
                  aria-describedby={`${id}-move`}
                  onKeyDown={(event) => {
                    if (!event.altKey) return;
                    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                      event.preventDefault();
                      move(index, index + (event.key === "ArrowLeft" ? -1 : 1));
                    }
                  }}
                >
                  {name(calc)}
                </ValueButton>
              </Tag>
            </li>
          ))}
          <li>
            <Button
              ref={addRef}
              size="small"
              aria-expanded={open}
              aria-controls={`${id}-picker`}
              onClick={() => setOpen((current) => !current)}
            >
              <Icon name="plus" />
              {t("panels.legend.addValue")}
            </Button>
          </li>
        </ul>
        {full ? <Hint>{t("panels.legend.valuesFull", { max: MAX_CALCS })}</Hint> : null}
        {!open ? null : (
          // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes it from every control inside
          <div
            className="legend-values__picker"
            id={`${id}-picker`}
            onKeyDown={(event) => {
              // An Escape that cancels an input method's candidate stays with the input.
              if (event.key === "Escape" && !isComposingKey(event)) {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
                addRef.current?.focus();
              }
            }}
          >
            <ComboboxField
              combobox={combobox}
              label={t("panels.legend.searchValue")}
              value={search}
              onValueChange={setSearch}
              // The picker opened on purpose; typing searches right away.
              autoFocus
            />
            <ComboboxList
              combobox={combobox}
              label={t("panels.legend.values")}
              multiple
              scroll
              renderOption={({ calc }) => (
                <span className="legend-values__entry">
                  <span>{name(calc)}</span>
                  <span className="legend-values__explain">{explain(calc)}</span>
                </span>
              )}
            />
            {more || query !== "" ? null : (
              <Button variant="ghost" size="small" onClick={() => setMore(true)}>
                {t("panels.legend.moreValues")}
              </Button>
            )}
            {askPercentile ? (
              <div className="legend-values__percentile">
                <Field label={t("panels.legend.percentileNumber")} id={`${id}-p`}>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={PERCENTILE.min}
                    max={PERCENTILE.max}
                    step={1}
                    value={percent}
                    aria-invalid={percentInvalid}
                    onChange={(event) => setPercent(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !isComposingKey(event)) {
                        event.preventDefault();
                        event.stopPropagation();
                        addPercentile();
                      }
                    }}
                  />
                </Field>
                <Button size="small" disabled={percentInvalid || full} onClick={addPercentile}>
                  {t("panels.legend.addPercentile")}
                </Button>
              </div>
            ) : null}
            <p className="legend-values__status" role="status">
              {t("panels.legend.chosen", { count: values.length })}
            </p>
          </div>
        )}
      </Field>
    </div>
  );
}
