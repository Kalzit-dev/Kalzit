import { type ReactNode, type Ref, useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Hint } from "../../components/Hint";
import { IconButton } from "../../components/IconButton";
import type { MenuEntry } from "../../components/Menu";
import { MenuSheet } from "../../components/MenuSheet";
import { Select } from "../../components/Select";
import { type TabItem, Tabs } from "../../components/Tabs";
import { Toolbar, ToolbarGroup, ToolbarItem } from "../../components/Toolbar";
import { useI18n } from "../../i18n/i18n";
import { useBackGuard } from "../../lib/useBackGuard";
import "./resultBar.css";

/** The step from which size, time and the live state stand at the foot of the result. */
export const FOOT_FROM = 3;
/** The step from which the tabs are one select. */
export const TABS_SELECT_FROM = 5;

export interface ResultBarProps<K extends string> {
  /** The views of the result; left out before the first run. */
  views?:
    | {
        idBase: string;
        tabs: readonly TabItem<K>[];
        value: K;
        onChange: (key: K) => void;
        panelIdOf: (key: K) => string;
      }
    | undefined;
  /** How big the result is and how long it took. */
  size: string | null;
  /** How current a live result is. */
  live: string | null;
  /** What the result is drawn as; left out before the first run. */
  look?:
    | {
        value: string;
        options: readonly { value: string; label: string }[];
        onChange: (value: string) => void;
      }
    | undefined;
  /** The steps on the result: how many, and the card that holds them. */
  steps: {
    count: number;
    open: boolean;
    /** The id of the open card. */
    controls: string | undefined;
    onToggle: () => void;
    /** Opens the card with the list of steps to add. */
    onAdd: () => void;
    ref?: Ref<HTMLButtonElement> | undefined;
  };
  /** Left out without the right to export. */
  onExport?: (() => void) | undefined;
  /** "Summarize", where AI is on. */
  summary?: { button: ReactNode; entry: MenuEntry } | undefined;
  /** Left out without the right to change dashboards. */
  onAdd?: (() => void) | undefined;
  /** Why the result can neither be exported nor added now. */
  blocked?: string | undefined;
  onLevelChange: (level: number) => void;
}

/**
 * The row above Explore's result (board Explore091, frames 9 and 12): its views, its size, what
 * it is drawn as, and where to go on from here. It stands there before the first run as well.
 * Where it gets narrow, Export and Summarize go into "More", then "Add step" gets short, then
 * size and live state go to the foot of the result, then "Add to dashboard" gets short, and at
 * last the tabs are a select. The way to a dashboard is a word at every width.
 */
export function ResultBar<K extends string>({
  views,
  size,
  live,
  look,
  steps,
  onExport,
  summary,
  onAdd,
  blocked,
  onLevelChange,
}: ResultBarProps<K>) {
  const { t } = useI18n();
  const none = steps.count === 0;
  const addStep = t("analysis.steps.add");
  const addToDashboard = t("explore.addToDashboard");
  return (
    <Toolbar moreLabel={t("explore.bar.more")} onLevelChange={onLevelChange}>
      <ToolbarGroup key="views">
        {views === undefined ? (
          <ToolbarItem key="not-run">
            <Hint>{t("explore.result.notRun")}</Hint>
          </ToolbarItem>
        ) : (
          <ToolbarItem key="views" shortFrom={TABS_SELECT_FROM}>
            {(short) => <Tabs label={t("explore.result")} {...views} asSelect={short} />}
          </ToolbarItem>
        )}
        {size === null ? null : (
          <ToolbarItem key="size" fold={FOOT_FROM}>
            <Size text={size} />
          </ToolbarItem>
        )}
        {live === null ? null : (
          <ToolbarItem key="live" fold={FOOT_FROM}>
            <LiveNote>{live}</LiveNote>
          </ToolbarItem>
        )}
      </ToolbarGroup>
      {look === undefined ? null : (
        <ToolbarGroup align="end" key="look">
          <ToolbarItem key="look" shrink>
            <LookSelect look={look} />
          </ToolbarItem>
        </ToolbarGroup>
      )}
      <ToolbarGroup align="end" key="on" label={t("explore.result.actions")}>
        <ToolbarItem key="steps" shortFrom={2}>
          {(short) => (
            // One button for both, so the focus stays on it when the first step arrives.
            <Button
              ref={steps.ref}
              variant="ghost"
              icon={none ? "plus" : undefined}
              pressed={none ? undefined : steps.open}
              detail={none ? undefined : steps.count}
              aria-label={none && short ? addStep : undefined}
              aria-haspopup={none ? "dialog" : undefined}
              aria-controls={steps.controls}
              onClick={none ? steps.onAdd : steps.onToggle}
            >
              {!none ? t("analysis.steps.title") : short ? t("explore.result.step") : addStep}
            </Button>
          )}
        </ToolbarItem>
        {onExport === undefined ? null : (
          <ToolbarItem
            key="export"
            fold={1}
            menuEntry={{
              key: "export",
              label: t("analysis.export.button"),
              icon: "download",
              reason: blocked,
              onSelect: onExport,
            }}
          >
            <IconButton
              icon="download"
              label={t("analysis.export.button")}
              disabledReason={blocked}
              onClick={onExport}
            />
          </ToolbarItem>
        )}
        {summary === undefined ? null : (
          <ToolbarItem key="summary" fold={1} menuEntry={summary.entry}>
            {summary.button}
          </ToolbarItem>
        )}
        {onAdd === undefined ? null : (
          <ToolbarItem key="add" shortFrom={4}>
            {(short) => (
              // Blocked it can still be reached, and says why.
              <Button
                aria-label={short ? addToDashboard : undefined}
                aria-disabled={blocked === undefined ? undefined : true}
                title={blocked}
                onClick={blocked === undefined ? onAdd : undefined}
              >
                {short ? t("explore.result.toDashboard") : addToDashboard}
              </Button>
            )}
          </ToolbarItem>
        )}
      </ToolbarGroup>
    </Toolbar>
  );
}

/** A quiet line whose figures keep their width as they change. */
function Size({ text }: { text: string }) {
  return (
    <Hint>
      <span className="result-bar__size">{text}</span>
    </Hint>
  );
}

/** Size, time and live state below the result, where the row above has no room for them. */
export function ResultFoot({ size, live }: { size: string | null; live: string | null }) {
  if (size === null && live === null) {
    return null;
  }
  return (
    <div className="result-foot">
      {size === null ? null : <Size text={size} />}
      {size === null || live === null ? null : <span aria-hidden="true">·</span>}
      {live === null ? null : <LiveNote>{live}</LiveNote>}
    </div>
  );
}

/** Seen in the row or at the foot; heard from `SpokenLive`, which stays when the row folds. */
function LiveNote({ children }: { children: string }) {
  return <Hint aria-hidden="true">{children}</Hint>;
}

/** How current a live result is, for screen readers: one element wherever the words are seen. */
export function SpokenLive({ text }: { text: string | null }) {
  return (
    <p className="visually-hidden" role="status">
      {text}
    </p>
  );
}

export interface PhoneResultBarProps<K extends string> {
  /** The views of the result, and what stands beside it on a wider window. */
  views: Omit<NonNullable<ResultBarProps<K>["views"]>, "panelIdOf">;
  look: ResultBarProps<K>["look"];
  /** The ways on from the result. */
  entries: readonly MenuEntry[];
}

/** A sheet has no tooltip to say why an entry does nothing: the reason stands under its words. */
function explained(entry: MenuEntry): MenuEntry {
  return (entry.kind === undefined || entry.kind === "action") && entry.reason !== undefined
    ? { ...entry, description: entry.reason }
    : entry;
}

/**
 * The row above the result on a phone (board Explore091, frame 14): one select for the views, the
 * schema and the steps, one for what the result is drawn as, and a menu with the ways on.
 */
export function PhoneResultBar<K extends string>({ views, look, entries }: PhoneResultBarProps<K>) {
  const { t } = useI18n();
  return (
    <div className="result-phone">
      <div className="result-phone__view">
        <Tabs label={t("explore.result")} {...views} asSelect />
      </div>
      {look === undefined ? null : (
        <div className="result-phone__look">
          <LookSelect look={look} />
        </div>
      )}
      <MenuSheet
        icon="more"
        label={t("explore.result.actions")}
        entries={entries.map(explained)}
      />
    </div>
  );
}

/**
 * The card that stands in the result's place on a phone. Back closes it, as it closes a dialog.
 * What opened or closed it may be gone with it (a button of the start help, an entry of the
 * history): then the focus goes to the card's heading, and afterwards to the select of the views.
 */
export function PhoneCard({
  name,
  startAt,
  onClose,
  children,
}: {
  name: string;
  /** What takes the focus in place of the heading, as a selector. */
  startAt?: string | undefined;
  onClose: () => void;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  useBackGuard(true, { onClose, hasInput: () => false, onKept: () => undefined });
  const onShown = useEffectEvent(() => {
    if (focusLost() && startAt !== undefined) {
      card.current?.querySelector<HTMLElement>(startAt)?.focus();
    }
    const heading = card.current?.querySelector<HTMLElement>("h2");
    if (focusLost() && heading != null) {
      heading.tabIndex = -1;
      heading.focus();
    }
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: another card in the same place
  useEffect(() => onShown(), [name]);
  useEffect(
    () => () => {
      if (focusLost()) {
        document.querySelector<HTMLElement>(".result-phone__view button")?.focus();
      }
    },
    [],
  );
  return (
    <div className="result-phone-card" ref={card}>
      {children}
    </div>
  );
}

function focusLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

function LookSelect({ look }: { look: NonNullable<ResultBarProps<string>["look"]> }) {
  const { t } = useI18n();
  return (
    <Select aria-label={t("explore.visualization")} value={look.value} onChange={look.onChange}>
      {look.options.map((one) => (
        <option key={one.value} value={one.value}>
          {one.label}
        </option>
      ))}
    </Select>
  );
}

/**
 * Says once per run, for screen readers, how big the result is and how long it took. What comes
 * after it (live results, more pages) is not said again.
 */
export function SpokenSize({ run, text }: { run: number | undefined; text: string | null }) {
  const [said, setSaid] = useState<{ run: number; text: string } | null>(null);
  if (run !== undefined && text !== null && said?.run !== run) {
    setSaid({ run, text });
  }
  return (
    <p className="visually-hidden" aria-live="polite">
      {said === null ? null : <span key={said.run}>{said.text}</span>}
    </p>
  );
}

/** A card beside the result: its name, how many it holds, help, and the way to close it. */
export function SideCard({
  id,
  title,
  count,
  help,
  closeLabel,
  onClose,
  children,
}: {
  id: string;
  title: string;
  count?: number | undefined;
  help?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Card
      id={id}
      padded
      titleAs="h2"
      title={
        count === undefined ? (
          title
        ) : (
          <>
            {title} <span className="side-card__count">{count}</span>
          </>
        )
      }
      headerEnd={
        <span className="side-card__end">
          {help}
          <IconButton icon="close" label={closeLabel} onClick={onClose} />
        </span>
      }
    >
      {children}
    </Card>
  );
}
