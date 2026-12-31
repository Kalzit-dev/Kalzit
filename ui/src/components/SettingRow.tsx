import { type HTMLAttributes, type ReactNode, useEffect, useId, useRef } from "react";
import { useI18n } from "../i18n/i18n";
import { Button } from "./Button";
import { Card } from "./Card";
import { FieldContext, type FieldControlProps, FieldError } from "./Field";
import { Icon } from "./Icon";
import "./settingRow.css";

/**
 * What the line under a setting says about its value (board SettingsRedesign2, frame 6): words,
 * never a badge and never a color on the control. An error is no state: it goes to `error`.
 */
export type SettingState =
  /** The change is on its way. */
  | { kind: "saving" }
  /** The change is kept; for a moment after it, where no toast says so. */
  | { kind: "saved" }
  /** The value differs from the default; `onReset` puts it back. */
  | { kind: "changed"; defaultText: string; onReset?: (() => void) | undefined }
  /** The value comes from the level above; `value` is what applies there. */
  | { kind: "inherited"; value: string }
  /** The level above sets the most that is allowed here; `max` with its unit, as text. */
  | { kind: "limited"; max: string }
  /** It has no effect while the server has it off; `link` leads to the server's page. */
  | { kind: "serverOff"; link?: ReactNode }
  /** The environment or the file holds the value, so it cannot be changed here. */
  | { kind: "overridden"; source: string }
  /** The change applies with the next restart; `active` is what applies until then. */
  | { kind: "restart"; active: string };

/** The props for a control that does not read a field itself, such as a `fieldset` of checks. */
export interface SettingControlProps {
  "aria-labelledby": string;
  "aria-describedby"?: string | undefined;
  "aria-invalid"?: true | undefined;
}

export interface SettingRowProps {
  /** The setting's name; it names the control. */
  label: ReactNode;
  /** The level of the label as a heading; `h3` when left out. */
  labelAs?: "h2" | "h3" | "h4";
  /** What the setting does, at most two sentences. */
  help?: ReactNode;
  /** A line under the help that is no part of the setting, such as whom it does not reach. */
  note?: ReactNode;
  /**
   * What applies right now. A row that says "Saving…" and "Saved" gets `null` before that, not
   * nothing: a live region is read out only when it was there before its text.
   */
  state?: SettingState | null | undefined;
  /** Why the value was refused, under the control; marks the control invalid. */
  error?: ReactNode;
  /** Off for a check that runs while someone types; a refusal by the server is said at once. */
  announceError?: boolean;
  /** With `error`: the value that still applies, when the control shows another one. */
  inEffect?: string | undefined;
  /** With `inEffect`: puts the control back to the value that applies ("Discard"). */
  onDiscard?: (() => void) | undefined;
  /**
   * `beside` puts the control right of the text; a control with a `width` goes below the text
   * where the card is narrow, a switch or a button stays beside it. `stacked` always puts it
   * below, across the row: a text area, a list, tiles.
   */
  layout?: "beside" | "stacked";
  /**
   * The width that the controls of a card share, so their left edges line up: `field` for a
   * select, a text or a list, `number` for a number. Left out, the control has its own width.
   */
  width?: "field" | "number" | undefined;
  /** The id of the row, for a link or a search that leads to it. */
  id?: string | undefined;
  /** Reached through a search or a link: a quiet tint for a moment, never a frame. */
  found?: boolean;
  /**
   * One control that reads a field (`Input`, `Textarea`, `Select`, `NativeSelect`, `Switch`,
   * `SegmentedControl`), or a function that gets the row's name and texts for any other.
   */
  children: ReactNode | ((control: SettingControlProps) => ReactNode);
}

const CONTROL = ["input", "select", "textarea", "button"]
  .map((name) => `.setting-row__control ${name}:not(:disabled, [tabindex="-1"])`)
  .join(", ");

const given = (part: ReactNode) => part !== undefined && part !== null && part !== false;

/** One setting that applies at once: name, sentence and state on the left, its control on the right. */
export function SettingRow({
  label,
  labelAs: Heading = "h3",
  help,
  note,
  state,
  error,
  announceError = true,
  inEffect,
  onDiscard,
  layout = "beside",
  width,
  id,
  found = false,
  children,
}: SettingRowProps) {
  const { t } = useI18n();
  const base = useId();
  const labelId = `${base}-label`;
  const description = [
    given(error) ? `${base}-error` : null,
    given(error) && inEffect !== undefined ? `${base}-effect` : null,
    given(help) ? `${base}-help` : null,
    given(note) ? `${base}-note` : null,
    state === undefined || state === null ? null : `${base}-state`,
  ]
    .filter((part) => part !== null)
    .join(" ");
  const shared = {
    "aria-describedby": description === "" ? undefined : description,
    "aria-invalid": given(error) ? (true as const) : undefined,
  };
  const field: FieldControlProps = { id: `${base}-control`, labelId, ...shared };
  const own = typeof children === "function";
  // Reset and Discard go once they have worked: the focus moves on to the row's control.
  const row = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const resettable = state?.kind === "changed" && state.onReset !== undefined;
  const discardable = given(error) && inEffect !== undefined && onDiscard !== undefined;
  useEffect(() => {
    if (!pressed.current || resettable || discardable) {
      return;
    }
    pressed.current = false;
    if (document.activeElement === null || document.activeElement === document.body) {
      row.current?.querySelector<HTMLElement>(CONTROL)?.focus();
    }
  }, [resettable, discardable]);
  const once = (act: () => void) => () => {
    pressed.current = true;
    act();
  };
  const classes = [
    "setting-row",
    layout === "stacked" ? "setting-row--stacked" : null,
    width === undefined ? null : `setting-row--${width}`,
    found ? "setting-row--found" : null,
  ]
    .filter((name) => name !== null)
    .join(" ");
  return (
    <div ref={row} id={id} className={classes} tabIndex={id === undefined ? undefined : -1}>
      <div className="setting-row__text">
        <Heading className="setting-row__label" id={labelId}>
          {own ? label : <label htmlFor={field.id}>{label}</label>}
        </Heading>
        {given(help) ? (
          <p className="setting-row__help" id={`${base}-help`}>
            {help}
          </p>
        ) : null}
        {given(note) ? (
          <div className="setting-row__help" id={`${base}-note`}>
            {note}
          </div>
        ) : null}
        {state === undefined ? null : <SavedLine state={state} id={`${base}-state`} />}
        {state === undefined || state === null ? null : (
          <StateLine state={state} id={`${base}-state`} labelId={labelId} once={once} />
        )}
      </div>
      <div className="setting-row__control">
        {own ? (
          children({ "aria-labelledby": labelId, ...shared })
        ) : (
          <FieldContext value={field}>{children}</FieldContext>
        )}
      </div>
      {given(error) ? (
        <div className="setting-row__error">
          <div id={`${base}-error`}>
            <FieldError announce={announceError}>{error}</FieldError>
          </div>
          {inEffect === undefined ? null : (
            <div className="setting-row__state">
              <span id={`${base}-effect`}>{t("common.setting.inEffect", { value: inEffect })}</span>
              {onDiscard === undefined ? null : (
                <Button
                  variant="link"
                  id={`${base}-discard`}
                  aria-labelledby={`${base}-discard ${labelId}`}
                  onClick={once(onDiscard)}
                >
                  {t("common.setting.discard")}
                </Button>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The line that is read out: there and empty while nothing is being saved. */
function SavedLine({ state, id }: { state: SettingState | null; id: string }) {
  const { t } = useI18n();
  const kind = state?.kind;
  const says = kind === "saving" || kind === "saved";
  return (
    <p className="setting-row__state setting-row__saved" id={says ? id : undefined} role="status">
      {says ? t(kind === "saving" ? "common.setting.saving" : "common.setting.saved") : null}
    </p>
  );
}

function StateLine({
  state,
  id,
  labelId,
  once,
}: {
  state: SettingState;
  id: string;
  labelId: string;
  once: (act: () => void) => () => void;
}) {
  const { t } = useI18n();
  switch (state.kind) {
    case "saving":
    case "saved":
      return null;
    case "changed":
      return (
        <div className="setting-row__state">
          <span id={id}>{t("common.setting.changed", { value: state.defaultText })}</span>
          {state.onReset === undefined ? null : (
            <Button
              variant="link"
              id={`${id}-reset`}
              aria-labelledby={`${id}-reset ${labelId}`}
              onClick={once(state.onReset)}
            >
              {t("common.setting.reset")}
            </Button>
          )}
        </div>
      );
    case "inherited":
      return (
        <p className="setting-row__state" id={id}>
          {t("common.setting.inherited", { value: state.value })}
        </p>
      );
    case "limited":
      return (
        <p className="setting-row__state" id={id}>
          {t("common.setting.limited", { value: state.max })}
        </p>
      );
    case "serverOff":
      return (
        <p className="setting-row__state">
          <span id={id}>{t("common.setting.serverOff")}</span>
          {state.link}
        </p>
      );
    case "overridden":
      return (
        <p className="setting-row__state" id={id}>
          <Icon name="lock" />
          <span>{t("common.setting.overridden", { source: state.source })}</span>
        </p>
      );
    case "restart":
      return (
        <p className="setting-row__state" id={id}>
          {t("common.setting.restart", { value: state.active })}
        </p>
      );
  }
}

/**
 * `SettingRow`s where the frame is there already (a dialog, a tab): divided by a line, on the
 * edge of what surrounds them. On a page they stand in a `SettingCard`.
 */
export function SettingRows({ children }: { children?: ReactNode }) {
  return <div className="setting-rows">{children}</div>;
}

export interface SettingCardProps
  extends Omit<HTMLAttributes<HTMLElement>, "className" | "title" | "children"> {
  /** The name of the group; a page with one group needs none. */
  title?: ReactNode;
  /** The level of the title as a heading; `h2` when left out. */
  titleAs?: "h2" | "h3" | "h4";
  /** One sentence for all rows, in place of the same sentence on each. */
  lead?: ReactNode;
  /** With a title: a small picture before it and the lead, as `Card`'s `mark`. */
  mark?: ReactNode;
  /** The group's own action, at the end of its title line; neutral, never primary. */
  headerEnd?: ReactNode;
  /** A quiet line below the rows. */
  footnote?: ReactNode;
  /** `SettingRow`s. */
  children?: ReactNode;
}

/** A group of settings that apply at once. A form with Save uses `Field`s instead (D6). */
export function SettingCard({
  title,
  titleAs = "h2",
  lead,
  headerEnd,
  footnote,
  children,
  ...rest
}: SettingCardProps) {
  return (
    <Card
      title={title}
      titleAs={titleAs}
      description={title === undefined ? undefined : lead}
      headerEnd={headerEnd}
      {...rest}
    >
      {title === undefined && given(lead) ? <p className="setting-card__lead">{lead}</p> : null}
      <div className="setting-rows setting-rows--card">{children}</div>
      {given(footnote) ? <p className="setting-card__footnote">{footnote}</p> : null}
    </Card>
  );
}
