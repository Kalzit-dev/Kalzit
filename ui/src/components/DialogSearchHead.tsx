import type { KeyboardEventHandler, ReactNode, Ref } from "react";
import { Icon } from "./Icon";
import { IconButton } from "./IconButton";
import "./dialogSearchHead.css";

export interface DialogSearchHeadProps {
  /** The dialog's name, its heading. */
  title: string;
  /** The id of the title, which names the dialog. */
  titleId: string;
  /** The name of the close button. */
  closeLabel: string;
  /** The X: closes the dialog. */
  onClose: () => void;
  /** The `DialogSearchField` and what is only read out with it. */
  children: ReactNode;
}

/**
 * The head of a dialog that is searched as a whole: the title with Close, and the search below.
 * It stands still while the dialog's list scrolls. A dialog without a search is a `Dialog`.
 */
export function DialogSearchHead({
  title,
  titleId,
  closeLabel,
  onClose,
  children,
}: DialogSearchHeadProps) {
  return (
    <header className="dialog-search-head">
      <div className="dialog-search-head__top">
        <h2 id={titleId} className="dialog-search-head__title">
          {title}
        </h2>
        <IconButton icon="close" label={closeLabel} onClick={onClose} />
      </div>
      {children}
    </header>
  );
}

export interface DialogSearchFieldProps {
  /** Names the field; also its placeholder. */
  label: string;
  /** What stands in the field. */
  value: string;
  /** Called with the text at every change. */
  onValueChange: (value: string) => void;
  /** The keys that move through the hits under the head. */
  onKeyDown?: KeyboardEventHandler<HTMLInputElement> | undefined;
  /** At the end of the field, for the eye only ("3 found"): announce it in a status of its own. */
  count?: string | undefined;
  /** The input, for the place that puts the focus there. */
  ref?: Ref<HTMLInputElement> | undefined;
}

/** The search field in a dialog's head: a magnifier, the input and a quiet count. */
export function DialogSearchField({
  label,
  value,
  onValueChange,
  onKeyDown,
  count,
  ref,
}: DialogSearchFieldProps) {
  return (
    <div className="dialog-search-head__search">
      <Icon name="search" />
      <input
        ref={ref}
        type="search"
        className="dialog-search-head__input"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onValueChange(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      {count === undefined ? null : (
        <span className="dialog-search-head__count" aria-hidden="true">
          {count}
        </span>
      )}
    </div>
  );
}
