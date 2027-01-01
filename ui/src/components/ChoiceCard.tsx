import { type ReactNode, useId } from "react";
import { Icon } from "./Icon";
import { useRadio } from "./radioProps";
import "./choiceCard.css";

interface ChoiceProps {
  /** The value the group takes when this one is chosen. */
  value: string;
  /** The choice in words: its accessible name. */
  label: ReactNode;
  /** It cannot be chosen now. */
  disabled?: boolean;
}

export interface ChoiceCardProps extends ChoiceProps {
  /** A quiet word after the name that belongs to it: "recommended". */
  note?: ReactNode;
  /** What choosing it means, read as its description. */
  description?: ReactNode;
  /**
   * An icon or short mark in front, instead of the round radio button; the chosen card then has a
   * check at its end. Decoration: the name says the same.
   */
  mark?: ReactNode;
  /**
   * One line, for a choice that stands over the work it starts: the description is left to the
   * pointer's tip and screen readers.
   */
  compact?: boolean;
  /** Double click: chosen and confirmed at once, as the dialog's main button would. */
  onConfirm?: (() => void) | undefined;
}

/**
 * One choice of a `RadioGroup` as a card: for two to four ways to go on that need a sentence each.
 * The whole card is the pointer target. Plain choices in a form are `Radio`s.
 */
export function ChoiceCard({
  value,
  label,
  note,
  description,
  mark,
  compact = false,
  disabled = false,
  onConfirm,
}: ChoiceCardProps) {
  const radio = useRadio(value);
  const id = useId();
  const marked = mark !== undefined;
  return (
    // The double click is a shortcut for the mouse; the dialog's button does the same.
    <label
      className={compact ? "choice-card choice-card--compact" : "choice-card"}
      title={compact && typeof description === "string" ? description : undefined}
      onDoubleClick={disabled ? undefined : onConfirm}
    >
      <input
        {...radio}
        className={marked ? "choice-card__input choice-card__input--over" : "choice-card__input"}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={description === undefined ? undefined : `${id}-description`}
      />
      {marked ? (
        <span className="choice-card__mark" aria-hidden="true">
          {mark}
        </span>
      ) : null}
      <span className="choice-card__text">
        <span className="choice-card__label" id={`${id}-label`}>
          {label}
          {note === undefined ? null : (
            <>
              {" "}
              <span className="choice-card__note">· {note}</span>
            </>
          )}
        </span>
        {description === undefined ? null : (
          <span
            className={compact ? "visually-hidden" : "choice-card__description"}
            id={`${id}-description`}
          >
            {description}
          </span>
        )}
      </span>
      {marked ? <Icon name="check" className="choice-card__check" /> : null}
    </label>
  );
}

export interface PictureTileProps extends ChoiceProps {
  /** A second line under the name, read as its description. */
  hint?: ReactNode;
  /** What it looks like, drawn by the place that knows it. Decoration: the name says it. */
  picture: ReactNode;
  /** A `Badge` or `Tag` after the name ("New"), read with the description. */
  badge?: ReactNode;
  /**
   * It cannot be chosen, for the reason `hint` gives. Other than `disabled` it is still reached
   * with the keyboard, so the reason is read there.
   */
  unavailable?: boolean;
  /**
   * What makes an unavailable one available: a `Button` below it, a target of its own. `null` for
   * a tile that had one or may get one, so it keeps its place and the focus when that changes.
   */
  action?: ReactNode;
  /**
   * `row`: the picture at the start, name and hint beside it, for a narrow list. `small`: for many
   * small pictures, without a frame, the name in the middle under each.
   */
  layout?: "tile" | "row" | "small";
}

const ignore = () => undefined;

/**
 * One choice of a `RadioGroup` that is judged by its look (a theme, a chart type): the picture,
 * the name under it, a check on the chosen one. The group's `columns` lays the tiles out, or a
 * grid of the place around them.
 */
export function PictureTile({
  value,
  label,
  hint,
  picture,
  badge,
  disabled = false,
  unavailable = false,
  action,
  layout = "tile",
}: PictureTileProps) {
  const radio = useRadio(value);
  const id = useId();
  const described = [
    badge === undefined ? null : `${id}-badge`,
    hint === undefined ? null : `${id}-hint`,
  ].filter((part) => part !== null);
  const classes = [
    "choice-card",
    "choice-card--picture",
    layout === "tile" ? null : `choice-card--${layout}`,
  ].filter((name) => name !== null);
  const card = (
    <label className={classes.join(" ")}>
      <input
        {...radio}
        onChange={unavailable ? ignore : radio.onChange}
        className="choice-card__input choice-card__input--over"
        disabled={disabled}
        aria-disabled={unavailable ? true : undefined}
        aria-labelledby={`${id}-label`}
        aria-describedby={described.length === 0 ? undefined : described.join(" ")}
      />
      <span className="choice-card__picture" aria-hidden="true">
        {picture}
      </span>
      <span className="choice-card__line">
        <span className="choice-card__label" id={`${id}-label`}>
          {label}
        </span>
        <Icon name="check" className="choice-card__check" />
      </span>
      {badge === undefined ? null : (
        <span className="choice-card__badge" id={`${id}-badge`}>
          {badge}
        </span>
      )}
      {hint === undefined ? null : (
        <span className="choice-card__description" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </label>
  );
  return action === undefined ? (
    card
  ) : (
    <div className="choice-card-with-action">
      {card}
      {action}
    </div>
  );
}
