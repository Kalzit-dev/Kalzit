import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Icon } from "./Icon";
import "./addPlace.css";

export interface AddPlaceProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className" | "children"> {
  /** What it adds: "Pin dashboard". */
  children: ReactNode;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * The place where the next one of a list would stand, dashed, with a plus: a press adds it there.
 * At the end of what it adds to; an action in a toolbar or a form is a `Button` with the icon.
 */
export function AddPlace({ children, className, ref, ...rest }: AddPlaceProps) {
  return (
    <button
      ref={ref}
      type="button"
      className={className === undefined ? "add-place" : `add-place ${className}`}
      {...rest}
    >
      <Icon name="plus" />
      <span>{children}</span>
    </button>
  );
}
