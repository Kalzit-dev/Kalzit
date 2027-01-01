import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

export interface DialogTriggerProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick" | "aria-haspopup"> {
  /** Opens the dialog. */
  onOpen: () => void;
  /**
   * The look of the place: the button brings none of its own, so the place also brings the
   * 44 px on touch. Without it the button looks like the browser's.
   */
  className?: string | undefined;
  ref?: Ref<HTMLButtonElement> | undefined;
  /** What stands in the button and names it. */
  children: ReactNode;
}

/**
 * A button that opens a dialog and brings no look (the search opener of the top bar, which looks
 * like a field). A button with the kit's look is a `Button`.
 */
export function DialogTrigger({ onOpen, ref, children, ...rest }: DialogTriggerProps) {
  return (
    <button ref={ref} type="button" aria-haspopup="dialog" onClick={onOpen} {...rest}>
      {children}
    </button>
  );
}
