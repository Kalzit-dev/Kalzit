import { Children, Fragment, type HTMLAttributes, type ReactNode } from "react";
import { CutText } from "./CutText";
import { Icon, type IconName } from "./Icon";
import "./tag.css";

interface TagBase extends Omit<HTMLAttributes<HTMLSpanElement>, "className" | "onToggle"> {
  /** Code, labels and keys (`severity = critical`): the monospaced font, without ligatures. */
  mono?: boolean;
  /** An icon before the text: what kind of value it is (a clock for a time). */
  icon?: IconName | undefined;
  /** Further classes for the place the tag sits in (layout only). */
  className?: string | undefined;
  children: ReactNode;
}

/**
 * A tag that can be removed has a small close button after its text that calls `onRemove`; its
 * name is `removeLabel` ("Remove step filter"), since an icon alone says nothing. While it cannot
 * be removed (`removeDisabled`: being saved) the button keeps its focus and answers no clicks.
 */
type Removable =
  | {
      onRemove?: undefined;
      removeLabel?: undefined;
      removeTitle?: undefined;
      removeDisabled?: undefined;
    }
  | {
      onRemove: () => void;
      removeLabel: string;
      /** The remove button's tooltip. */
      removeTitle?: string | undefined;
      /** The remove button stays, but cannot be used now. */
      removeDisabled?: boolean | undefined;
    };

/**
 * A tag that can be chosen is a toggle button (`aria-pressed`): a filter among several, a
 * suggested question. Chosen, it has a quiet neutral tint and a stronger weight, never a colored
 * frame. It cannot be removed as well: a chosen filter that can also go away is two controls.
 */
type Selectable =
  | { selected?: undefined; onToggle?: undefined; disabled?: undefined }
  | {
      selected: boolean;
      onToggle: (selected: boolean) => void;
      /** Shown, but it cannot be chosen right now. */
      disabled?: boolean | undefined;
      onRemove?: undefined;
      removeLabel?: undefined;
      removeTitle?: undefined;
      removeDisabled?: undefined;
    };

/** A tag that does something with its value (shows that time on the page) is a button. */
type Pressable =
  | { onPress?: undefined }
  | {
      /** What a press does with the value. */
      onPress: () => void;
      selected?: undefined;
      onToggle?: undefined;
      onRemove?: undefined;
      removeLabel?: undefined;
      removeTitle?: undefined;
      removeDisabled?: undefined;
    };

export type TagProps = TagBase & Removable & Selectable & Pressable;

/**
 * The tag's own words in a box that ends in an ellipsis where the tag has no room for them, with
 * all of them in its tooltip. What else stands in the tag (an icon, a part with a look of its own)
 * stays as it is, and so does a mere space between two parts.
 */
function wordsOf(children: ReactNode): ReactNode {
  const parts: ReactNode[] = [];
  let words = "";
  const end = () => {
    if (words.trim() === "") {
      parts.push(words);
    } else {
      parts.push(<CutText text={words} className="tag__text" />);
    }
    words = "";
  };
  Children.forEach(children, (child) => {
    if (typeof child === "string" || typeof child === "number") {
      words += String(child);
    } else if (child !== null && child !== undefined && typeof child !== "boolean") {
      end();
      parts.push(child);
    }
  });
  end();
  // biome-ignore lint/suspicious/noArrayIndexKey: the parts keep their order
  return parts.map((part, index) => <Fragment key={index}>{part}</Fragment>);
}

/**
 * A small chip for a value that belongs to something (a label, a filter, a step), optionally
 * with a button that removes it (board KitCss087, frame 8: `region = eu` and its close button),
 * or as a whole a toggle that can be chosen or a button. A neutral pill in a hairline, never a colored frame.
 * Its text is read where it stands; one longer than the place ends in an ellipsis.
 */
export function Tag(props: TagProps) {
  const {
    mono = false,
    icon,
    onPress,
    onRemove,
    removeLabel,
    removeTitle,
    removeDisabled = false,
    selected,
    onToggle,
    disabled,
    className,
    children,
    ...rest
  } = props;
  const classes = [
    "tag",
    mono ? "tag--mono" : null,
    onToggle === undefined && onPress === undefined ? null : "tag--selectable",
    className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
  const content = wordsOf(children);
  const sign = icon === undefined ? null : <Icon name={icon} />;
  if (onToggle !== undefined || onPress !== undefined) {
    // The span's own handlers do not fit a button; such a tag takes its title, id, data-*
    // and aria-* attributes (aria-pressed stays its own).
    const passed = Object.fromEntries(
      Object.entries(rest).filter(
        ([key]) =>
          key === "title" || key === "id" || key.startsWith("data-") || key.startsWith("aria-"),
      ),
    );
    return (
      <button
        {...passed}
        type="button"
        className={classes}
        aria-pressed={onToggle === undefined ? undefined : selected === true}
        disabled={disabled === true}
        onClick={onPress ?? (() => onToggle?.(selected !== true))}
      >
        {sign}
        {content}
      </button>
    );
  }
  return (
    <span className={classes} {...rest}>
      {sign}
      {content}
      {onRemove === undefined ? null : (
        <button
          type="button"
          className="tag__remove target-pad"
          aria-label={removeLabel}
          title={removeTitle}
          aria-disabled={removeDisabled ? true : undefined}
          onClick={removeDisabled ? undefined : onRemove}
        >
          <Icon name="close" />
        </button>
      )}
    </span>
  );
}
