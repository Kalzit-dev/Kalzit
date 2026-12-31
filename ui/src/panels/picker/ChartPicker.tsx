import { type KeyboardEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { StepKind } from "../../analysis/steps";
import type { Shape } from "../../api/generated/shapes";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { PictureTile } from "../../components/ChoiceCard";
import { DisclosureSection } from "../../components/Disclosure";
import { EmptyState } from "../../components/EmptyState";
import { Hint } from "../../components/Hint";
import { ListSearch } from "../../components/ListToolbar";
import { RadioGroup } from "../../components/Radio";
import { SegmentedControl } from "../../components/SegmentedControl";
import { type MessageKey, useI18n } from "../../i18n/i18n";
import { isComposingKey } from "../../lib/ime";
import { useEscapeLayer } from "../../lib/layers";
import { dateTimeFormat } from "../../lib/regionalFormat";
import { zoneOption } from "../../lib/timeSettings";
import { parseFieldConfig } from "../fieldConfig/fieldConfig";
import { getPanel, panelDescription, panelName, useExternalPanels } from "../registry";
import type { AnyPanelPlugin } from "../types";
import { LiveSlots } from "./drawQueue";
import { ENTRIES } from "./entries";
import { type Needs, PICKER_GROUPS, type PickerEntry, type PickerGroup } from "./entry";
import { factsOf, isEmptyResult, type PickerResult, totalRows } from "./facts";
import { LivePicture } from "./LivePicture";
import { type Unfit, unfitReason } from "./needs";
import { GenericPreview } from "./previews";
import { MAX_SAMPLE_POINTS, sampleOf } from "./sample";
import { type Suggestion, suggestionsFor } from "./suggest";
import "../viz.css";
import "./chartPicker.css";

/** Live pictures at the same time; the others in view wait with their fixed drawing. */
const LIVE = 12;
const LIVE_PHONE = 6;
/** Pictures follow a new result this long after the last change, so typing redraws them once. */
const SETTLE_MS = 150;

export interface ChartPickerProps {
  value: string;
  options: unknown;
  fieldConfig: unknown;
  /** The result after the panel's steps, as the large preview holds it; null before the first. */
  result: PickerResult | null;
  /** The shapes the data sources can give, for a panel without a result. */
  shapes: readonly Shape[];
  /** The time range of the result, Unix ms. */
  range: { from: number; to: number };
  loading: boolean;
  failed: boolean;
  /** When the result arrived, Unix ms. */
  updatedAt: number;
  onChange: (type: string) => void;
  /** Adds a step to the panel; absent where its steps cannot change (a linked analysis). */
  onAddStep: ((step: StepKind) => void) | undefined;
  onClose: () => void;
  /** On a phone the types are rows: a picture, the name and the reason beside it. */
  phone: boolean;
}

interface Choice {
  entry: PickerEntry;
  panel: AnyPanelPlugin;
  name: string;
  unfit: Unfit | null;
}

const GROUP_NAMES: Record<PickerGroup, MessageKey> = {
  time: "picker.group.time",
  compare: "picker.group.compare",
  part: "picker.group.part",
  spread: "picker.group.spread",
  single: "picker.group.single",
  table: "picker.group.table",
  documents: "picker.group.documents",
  graph: "picker.group.graph",
  map: "picker.group.map",
  trace: "picker.group.trace",
  plugins: "picker.group.plugins",
};

/** A panel of a plugin: it names its shapes, and draws with code of its own, so no live picture. */
function pluginEntry(panel: AnyPanelPlugin): PickerEntry {
  const needs: Needs = {};
  if (panel.standalone !== true) {
    if (panel.shapes.includes("frame")) needs.frame = {};
    if (panel.shapes.includes("documents")) needs.documents = true;
    if (panel.shapes.includes("graph")) needs.graph = "any";
    if (panel.shapes.includes("trace")) needs.trace = true;
  }
  return { type: panel.type, group: "plugins", needs, words: panel.badge ?? "" };
}

/** `value`, but a later one only after it stayed the same for a moment; the first at once. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(value, settled)) return;
    const timer = setTimeout(() => setSettled(() => value), ms);
    return () => clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
}

const radiosIn = (root: HTMLElement | null) =>
  [...(root?.querySelectorAll<HTMLInputElement>("input[type=radio]") ?? [])].filter(
    (radio) => radio.closest("[hidden]") === null,
  );

/** The tile above or below in the same column, or the one before or after where there is none. */
function neighbour(
  radios: readonly HTMLInputElement[],
  from: HTMLInputElement,
  key: string,
): HTMLInputElement | undefined {
  const at = radios.indexOf(from);
  const step = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1;
  if (key === "ArrowUp" || key === "ArrowDown") {
    const own = from.getBoundingClientRect();
    const others = step === 1 ? radios.slice(at + 1) : radios.slice(0, at).reverse();
    const inColumn = others.find((radio) => {
      const box = radio.getBoundingClientRect();
      const apart = step === 1 ? box.top >= own.bottom : box.bottom <= own.top;
      return apart && Math.abs(box.left - own.left) < own.width / 2;
    });
    if (inColumn !== undefined) return inColumn;
  }
  return radios[(at + step + radios.length) % radios.length];
}

/**
 * The chart picker, open (board ChartPicker09): suggestions for the result, or every type in
 * groups, each drawn with the panel's own result. It reads the result the editor already holds
 * and never asks a data source. A type that does not fit says why, and offers the step that
 * would make it fit; the step is only added when someone presses its button.
 */
export function ChartPicker({
  value,
  options,
  fieldConfig,
  result,
  shapes,
  range,
  loading,
  failed,
  updatedAt,
  onChange,
  onAddStep,
  onClose,
  phone,
}: ChartPickerProps) {
  const { t, language, dateLocale, timeZone } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const plugins = useExternalPanels();
  const [search, setSearch] = useState("");
  const [chosenView, setChosenView] = useState<"suggested" | "all" | null>(null);
  const [opened, setOpened] = useState<Partial<Record<PickerGroup, boolean>>>({});
  // The type the picker was opened with stays among the suggestions, so there is a way back.
  const [before] = useState(value);
  const [said, setSaid] = useState("");
  const [slots] = useState(() => new LiveSlots(phone ? LIVE_PHONE : LIVE));
  const words = useDeferredValue(search).trim().toLocaleLowerCase();
  const number = new Intl.NumberFormat(language);

  const facts = useMemo(() => factsOf(result, shapes), [result, shapes]);
  const drawn = facts.known && !isEmptyResult(facts);
  const settled = useSettled(drawn ? result : null, SETTLE_MS);
  const config = useMemo(() => parseFieldConfig(fieldConfig), [fieldConfig]);
  const { from, to } = range;
  const sample = useMemo(
    () =>
      settled === null
        ? null
        : sampleOf(settled, { range: { from, to }, config, dateLocale, timeZone }),
    [settled, from, to, config, dateLocale, timeZone],
  );

  const choices = useMemo((): Choice[] => {
    const entries = [...ENTRIES, ...plugins.map(pluginEntry)];
    return entries.flatMap((entry) => {
      const panel = getPanel(entry.type, plugins);
      return panel === undefined
        ? []
        : [{ entry, panel, name: panelName(t, panel), unfit: unfitReason(entry.needs, facts) }];
    });
  }, [plugins, facts, t]);
  // The options each picture is drawn with: the panel's own, and the defaults of other types.
  const defaults = useMemo(
    () => new Map(ENTRIES.map(({ type }) => [type, getPanel(type)?.options({}) as unknown])),
    [],
  );
  const ownOptions = useMemo(
    () => getPanel(value, plugins)?.options(options) as unknown,
    [value, plugins, options],
  );
  const suggestions = useMemo(() => (drawn ? suggestionsFor(facts) : []), [drawn, facts]);
  const view = suggestions.length === 0 ? "all" : (chosenView ?? "suggested");

  const matches =
    words === ""
      ? null
      : choices.filter(({ entry, name, panel }) => {
          // Anywhere in the name, else from the start of a word: "pie" is not in "gruppiert".
          const others = ` ${entry.words} ${panelDescription(t, panel) ?? ""}`;
          return (
            name.toLocaleLowerCase().includes(words) ||
            others.toLocaleLowerCase().includes(` ${words}`)
          );
        });

  function find(next: string) {
    setSearch(next);
    setSaid("");
  }
  // On a phone Escape goes to the sheet around the picker; text in the search goes first.
  useEscapeLayer(phone && search !== "", () => find(""));

  function choose(type: string) {
    if (type === value) return;
    onChange(type);
    const name = choices.find((choice) => choice.entry.type === type)?.name ?? type;
    setSaid(t("picker.chosen", { name }));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isComposingKey(event)) return;
    const target = event.target as HTMLElement;
    const typing = target === searchField.current;
    const { key } = event;
    if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (search === "") onClose();
      else find("");
      return;
    }
    const find = (event.ctrlKey || event.metaKey) && key.toLowerCase() === "f";
    if (find || (key === "/" && !typing)) {
      event.preventDefault();
      searchField.current?.focus();
      return;
    }
    if (!(target instanceof HTMLInputElement) || target.type !== "radio") return;
    if (key.startsWith("Arrow")) {
      event.preventDefault();
      const next = neighbour(radiosIn(root.current), target, key);
      next?.focus();
      // One that does not fit is reached, so its reason is read, but not chosen.
      if (next !== undefined && next.ariaDisabled !== "true") choose(next.value);
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (target.getAttribute("aria-disabled") !== "true") choose(target.value);
      else target.closest(".choice-card-with-action")?.querySelector("button")?.focus();
    }
  }

  const tile = ({ entry, panel, name, unfit }: Choice, suggestion?: Suggestion) => {
    const Preview = panel.Preview ?? GenericPreview;
    const step = unfit?.step;
    const about = () => {
      if (unfit !== null) {
        return unfit.have === undefined ? t(unfit.need) : `${t(unfit.need)} ${t(unfit.have)}`;
      }
      if (suggestion === undefined) return panelDescription(t, panel);
      const { count } = suggestion.params ?? {};
      const why = t(suggestion.why, {
        count: typeof count === "number" ? number.format(count) : "",
      });
      return suggestion.refId === undefined
        ? why
        : `${why} · ${t("picker.fromQuery", { query: suggestion.refId })}`;
    };
    const hint = about();
    return (
      <PictureTile
        key={entry.type}
        value={entry.type}
        label={name}
        layout={phone ? "row" : "tile"}
        unavailable={unfit !== null}
        {...(hint === undefined || hint === "" ? {} : { hint })}
        {...(panel.external === true
          ? {
              badge: (
                <Badge>
                  {panel.badge === undefined
                    ? t("panelPlugins.badge")
                    : t("panelPlugins.badgeBy", { publisher: panel.badge })}
                </Badge>
              ),
            }
          : {})}
        {...(step === undefined || onAddStep === undefined
          ? { action: null }
          : {
              action: (
                <Button
                  size="small"
                  icon="plus"
                  onClick={(event) => {
                    // The button goes once the type fits: the focus goes on to the type.
                    const card = event.currentTarget.closest(".choice-card-with-action");
                    card?.querySelector("input")?.focus();
                    onAddStep(step.kind);
                    setSaid(t("picker.stepAdded", { step: t(step.name) }));
                  }}
                >
                  {t("picker.addStep", { step: t(step.name) })}
                </Button>
              ),
            })}
        picture={
          <LivePicture
            entry={entry}
            sample={unfit === null ? sample : null}
            options={entry.type === value ? ownOptions : defaults.get(entry.type)}
            config={config}
            slots={slots}
          >
            <Preview />
          </LivePicture>
        }
      />
    );
  };

  const groups = PICKER_GROUPS.flatMap((group) => {
    const own = choices.filter((choice) => choice.entry.group === group);
    const fit = own.filter((choice) => choice.unfit === null).length;
    return own.length === 0 ? [] : [{ group, own, fit }];
  });

  const allGroups = [...groups.filter((g) => g.fit > 0), ...groups.filter((g) => g.fit === 0)].map(
    ({ group, own, fit }) => {
      // Folded where nothing fits, but never over the type the panel has.
      const folded = fit === 0 && !own.some((choice) => choice.entry.type === value);
      const open = opened[group] ?? !folded;
      return (
        <DisclosureSection
          key={group}
          size="small"
          titleAs="h4"
          title={t(GROUP_NAMES[group])}
          summaryStays
          summary={
            <span>
              {t("picker.groupFit", { fit: number.format(fit), count: number.format(own.length) })}
            </span>
          }
          open={open}
          onToggle={() => setOpened((last) => ({ ...last, [group]: !open }))}
        >
          <div className="chart-picker__tiles">{own.map((choice) => tile(choice))}</div>
        </DisclosureSection>
      );
    },
  );

  const rank = (type: string) => suggestions.findIndex((suggestion) => suggestion.type === type);
  const suggested = [...new Set([before, value, ...suggestions.map(({ type }) => type)])]
    // The types of the panel first, unless they are suggested anyway.
    .sort((a, b) => rank(a) - rank(b))
    .flatMap((type) => {
      const choice = choices.find(({ entry }) => entry.type === type);
      return choice === undefined
        ? []
        : [
            tile(
              choice,
              suggestions.find((suggestion) => suggestion.type === type),
            ),
          ];
    });

  const rows = totalRows(facts);
  const note = (): string | null => {
    if (!facts.known) return t(failed ? "picker.note.failed" : "picker.note.noResult");
    if (loading) {
      const time = dateTimeFormat(dateLocale, { timeStyle: "medium", ...zoneOption(timeZone) });
      return t("picker.note.running", { time: time.format(updatedAt) });
    }
    if (!drawn) return t("picker.note.empty");
    return rows !== null && rows > MAX_SAMPLE_POINTS
      ? t("picker.note.sample", { total: number.format(rows) })
      : null;
  };
  const shownNote = note();
  const found = matches === null ? "" : t("picker.found", { count: number.format(matches.length) });

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the controls inside it, which bubble here
    <div
      className="chart-picker"
      ref={root}
      onKeyDown={onKeyDown}
      // A choice applies at once and a search is nothing to lose: the sheet around it on a phone
      // must not take them for input that Escape and the Back button keep.
      onInput={(event) => event.stopPropagation()}
    >
      <div className="chart-picker__bar">
        <ListSearch
          ref={searchField}
          size="small"
          label={t("picker.search")}
          value={search}
          onChange={find}
          autoComplete="off"
          spellCheck={false}
        />
        {suggestions.length === 0 || matches !== null ? null : (
          <div>
            <SegmentedControl
              size="small"
              label={t("picker.view")}
              value={view}
              onChange={setChosenView}
              options={[
                { value: "suggested", label: t("picker.view.suggested") },
                { value: "all", label: t("picker.view.all") },
              ]}
            />
          </div>
        )}
      </div>
      {shownNote === null ? null : <Hint>{shownNote}</Hint>}
      <RadioGroup
        label={t("dashboards.editor.visualization")}
        hideLabel
        value={value}
        onChange={choose}
      >
        {matches !== null ? (
          matches.length === 0 ? (
            <EmptyState
              icon="search"
              title={t("picker.none")}
              action={{
                label: t("picker.clearSearch"),
                look: "secondary",
                onClick: () => {
                  find("");
                  searchField.current?.focus();
                },
              }}
            >
              {t("picker.noneHint")}
            </EmptyState>
          ) : (
            <div className="chart-picker__tiles">{matches.map((choice) => tile(choice))}</div>
          )
        ) : view === "suggested" ? (
          <div className="chart-picker__tiles">
            {suggested}
          </div>
        ) : (
          allGroups
        )}
      </RadioGroup>
      <p className="visually-hidden" role="status">
        {said === "" ? found : said}
      </p>
    </div>
  );
}
