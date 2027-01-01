import { type KeyboardEvent, type RefObject, useId, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Field, Input } from "../../components/Field";
import { FilterChip, FilterChipPart, FilterChips } from "../../components/FilterChip";
import { Popover } from "../../components/Popover";
import { Select } from "../../components/Select";
import { useI18n } from "../../i18n/i18n";
import { isComposingKey } from "../../lib/ime";
import {
  type AdhocFilter,
  decodeFilters,
  encodeFilter,
  type FilterOperator,
  MAX_FILTER_KEY,
  MAX_FILTER_VALUE,
  operatorKey,
} from "./adhoc";
import "./toolbar.css";

/** Which part of a filter the editor opens at: the field, the comparison or the value. */
type Part = "key" | "operator" | "value";

/** What the editor is open for: a new filter, or the filter at `index`. */
type Editing = { index: number | null; part: Part };

/**
 * The chips of an ad hoc variable in the bar (board ParityEditors, frame 10): field, comparison
 * and value in one quiet pill, the value in bold; a click on one part opens the editor at that
 * part, and each chip has its own remove button. "Add filter" opens the editor for a new one.
 * `operators` are those the variable's source can apply; `room` is how many filters the
 * dashboard may still take (the server allows 20 over all ad hoc variables).
 */
export function AdhocFilters({
  label,
  hideLabel = false,
  value,
  operators,
  room,
  onChange,
}: {
  label: string;
  /** The variable hides its label (`hide: "label"`); it stays for screen readers. */
  hideLabel?: boolean;
  /** The filters as the bar keeps them (`encodeFilter`). */
  value: readonly string[];
  operators: readonly FilterOperator[];
  room: number;
  onChange: (value: string[]) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const filters = decodeFilters(value);
  const blocked =
    operators.length === 0
      ? t("dashboards.filters.unsupported")
      : room <= 0
        ? t("dashboards.filters.full")
        : null;
  const [editing, setEditing] = useState<Editing | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  // The part or button the editor was opened from.
  const anchorRef = useRef<HTMLButtonElement>(null);
  const opName = (operator: FilterOperator) =>
    t(`dashboards.filters.operator.${operatorKey(operator)}`);
  const chipText = (filter: AdhocFilter) =>
    t("dashboards.filters.chip", {
      key: filter.key,
      operator: opName(filter.operator),
      value: filter.value,
    });

  const save = (index: number | null, filter: AdhocFilter) => {
    const next = [...filters];
    if (index === null) next.push(filter);
    else next[index] = filter;
    onChange(next.map(encodeFilter));
  };
  const isOpen = (index: number | null, part: Part) =>
    editing !== null && editing.index === index && editing.part === part;
  const toggle = (index: number | null, part: Part, anchor: HTMLButtonElement) => {
    anchorRef.current = anchor;
    setEditing(isOpen(index, part) ? null : { index, part });
  };

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of chips and a button, not a field set */}
      <div className="variables__item variables__filters" role="group" aria-label={label}>
        <span className={hideLabel ? "variables__label visually-hidden" : "variables__label"}>
          {label}
        </span>
        <FilterChips label={label} afterLast={addRef}>
          {filters.map((filter, index) => (
            <FilterChip
              // biome-ignore lint/suspicious/noArrayIndexKey: filters have no id; equal ones may repeat
              key={index}
              removeLabel={t("dashboards.filters.remove", { filter: chipText(filter) })}
              onRemove={() => onChange(filters.filter((_, i) => i !== index).map(encodeFilter))}
            >
              <FilterChipPart
                open={isOpen(index, "key")}
                aria-label={t("dashboards.filters.editKey", { filter: chipText(filter) })}
                onClick={(event) => toggle(index, "key", event.currentTarget)}
              >
                {filter.key}
              </FilterChipPart>
              <FilterChipPart
                open={isOpen(index, "operator")}
                tone="sign"
                aria-label={t("dashboards.filters.editOperator", { filter: chipText(filter) })}
                title={opName(filter.operator)}
                onClick={(event) => toggle(index, "operator", event.currentTarget)}
              >
                {operatorSign(filter.operator)}
              </FilterChipPart>
              <FilterChipPart
                open={isOpen(index, "value")}
                tone="value"
                aria-label={t("dashboards.filters.editValue", { filter: chipText(filter) })}
                onClick={(event) => toggle(index, "value", event.currentTarget)}
              >
                {filter.value === "" ? t("dashboards.filters.empty") : filter.value}
              </FilterChipPart>
            </FilterChip>
          ))}
        </FilterChips>
        <Button
          ref={addRef}
          variant="ghost"
          size="small"
          icon="plus"
          className="variables__add-filter"
          aria-haspopup="dialog"
          aria-expanded={isOpen(null, "key")}
          aria-disabled={blocked === null ? undefined : true}
          aria-describedby={blocked === null ? undefined : `${id}-blocked`}
          title={blocked ?? undefined}
          onClick={(event) => {
            if (blocked === null) toggle(null, "key", event.currentTarget);
          }}
        >
          <span className={filters.length === 0 ? undefined : "visually-hidden"}>
            {t("dashboards.filters.add")}
          </span>
        </Button>
        {blocked === null ? null : (
          <span id={`${id}-blocked`} className="visually-hidden">
            {blocked}
          </span>
        )}
      </div>
      {editing === null ? null : (
        <FilterEditor
          key={`${editing.index ?? "new"}-${editing.part}`}
          label={label}
          start={editing.index === null ? undefined : filters[editing.index]}
          part={editing.part}
          anchorRef={anchorRef}
          operators={operators}
          onSave={(filter) => {
            save(editing.index, filter);
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** The comparison as a short sign on the chip. */
export function operatorSign(operator: FilterOperator): string {
  switch (operator) {
    case "!=":
      return "≠";
    default:
      return operator;
  }
}

/**
 * A small popup next to the part that was clicked: field, comparison and value, then Apply.
 * Enter applies, Escape closes without a change; it starts at the part that was clicked.
 */
function FilterEditor({
  label,
  start,
  part,
  anchorRef,
  operators,
  onSave,
  onClose,
}: {
  label: string;
  start: AdhocFilter | undefined;
  part: Part;
  anchorRef: RefObject<HTMLElement | null>;
  operators: readonly FilterOperator[];
  onSave: (filter: AdhocFilter) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const keyRef = useRef<HTMLInputElement>(null);
  const operatorRef = useRef<HTMLButtonElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  const [key, setKey] = useState(start?.key ?? "");
  const [operator, setOperator] = useState<FilterOperator>(
    start?.operator !== undefined && operators.includes(start.operator)
      ? start.operator
      : (operators[0] ?? "="),
  );
  const [value, setValue] = useState(start?.value ?? "");
  const [tried, setTried] = useState(false);

  const keyError =
    key.trim() === ""
      ? t("dashboards.filters.keyRequired")
      : key.length > MAX_FILTER_KEY
        ? t("dashboards.filters.keyTooLong", { max: MAX_FILTER_KEY })
        : null;
  const valueError =
    value.length > MAX_FILTER_VALUE
      ? t("dashboards.filters.valueTooLong", { max: MAX_FILTER_VALUE })
      : null;

  const apply = () => {
    setTried(true);
    if (keyError !== null || valueError !== null) return;
    onSave({ key: key.trim(), operator, value });
  };
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !isComposingKey(event)) {
      event.preventDefault();
      apply();
    }
  };

  return (
    <Popover
      open
      onClose={onClose}
      anchorRef={anchorRef}
      title={
        start === undefined
          ? t("dashboards.filters.addTitle", { label })
          : t("dashboards.filters.editTitle", { label })
      }
      align="start"
      size="wide"
      hideTitle
      initialFocus={part === "key" ? keyRef : part === "operator" ? operatorRef : valueRef}
    >
      <div className="filter-editor__fields">
        <Field id={`${id}-key`} label={t("dashboards.filters.key")} error={tried ? keyError : null}>
          <Input
            ref={keyRef}
            value={key}
            maxLength={MAX_FILTER_KEY + 1}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setKey(event.currentTarget.value)}
            onKeyDown={onEnter}
          />
        </Field>
        <Field id={`${id}-op`} label={t("dashboards.filters.operator")}>
          <Select
            ref={operatorRef}
            value={operator}
            onChange={(next) => setOperator(next as FilterOperator)}
          >
            {operators.map((o) => (
              <option key={o} value={o}>
                {`${operatorSign(o)}  ${t(`dashboards.filters.operator.${operatorKey(o)}`)}`}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id={`${id}-value`}
          label={t("dashboards.filters.value")}
          error={tried ? valueError : null}
        >
          <Input
            ref={valueRef}
            value={value}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setValue(event.currentTarget.value)}
            onKeyDown={onEnter}
          />
        </Field>
      </div>
      <div className="filter-editor__actions">
        <Button size="small" onClick={onClose}>
          {t("dashboards.filters.cancel")}
        </Button>
        <Button variant="primary" size="small" onClick={apply}>
          {t("dashboards.filters.apply")}
        </Button>
      </div>
    </Popover>
  );
}
