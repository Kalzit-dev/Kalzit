import type { ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";
import "./nextStep.css";

export interface NextStepProps {
  /** The drawing before the two lines. */
  icon: IconName;
  /** What the step is, in a few words. */
  title: string;
  /** What it brings, on a line under the title. */
  text: string;
  /** What it started is on its way: the arrow turns into the turning icon. */
  loading?: boolean;
}

/** The look of a next step, for a router `Link` around `NextStepContent`. */
export const nextStepClass = "next-step";

/** Icon, title, text and arrow of a next step, inside a link or a `NextStepButton`. */
export function NextStepContent({ icon, title, text, loading = false }: NextStepProps) {
  return (
    <>
      <span className="next-step__icon" aria-hidden="true">
        <Icon name={icon} />
      </span>
      <span className="next-step__title">{title}</span>
      <span className="next-step__text">{text}</span>
      <span className="next-step__go" aria-hidden="true">
        {loading ? <Icon name="refresh" className="icon--busy" /> : <Icon name="arrowRight" />}
      </span>
    </>
  );
}

/**
 * One of a few ways to go on after something is done (setup), over the whole width: a button where
 * it starts something, else a `Link` with `nextStepClass`. While `loading` it keeps the focus and a
 * press does nothing.
 */
export function NextStepButton({
  icon,
  title,
  text,
  loading = false,
  onClick,
  ...rest
}: NextStepProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className" | "children" | "title">) {
  return (
    <button
      type="button"
      className={nextStepClass}
      aria-disabled={loading || undefined}
      onClick={(event) => {
        if (!loading) onClick?.(event);
      }}
      {...rest}
    >
      <NextStepContent icon={icon} title={title} text={text} loading={loading} />
    </button>
  );
}
