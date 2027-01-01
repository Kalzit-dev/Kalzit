import { type ReactNode, useId } from "react";
import { Button, buttonClass } from "./Button";
import { Icon, type IconName } from "./Icon";

/**
 * The one action of an empty state, drawn by the kit in the right look. A screen has one primary
 * button: `look` is "primary" (the default) when the empty state leads the screen, and
 * "secondary" where the page header already holds the same or the screen's main action.
 */
export interface EmptyStateAction {
  label: ReactNode;
  icon?: IconName | undefined;
  look?: "primary" | "secondary" | undefined;
  /** A button that does something here. */
  onClick?: (() => void) | undefined;
  /**
   * A link elsewhere in the app instead: draws the router's `<Link>` with the class and the
   * content given (`link: (look) => <Link to="/explore" search={{}} {...look} />`).
   */
  link?: ((look: { className: string; children: ReactNode }) => ReactNode) | undefined;
}

/** One of the steps that lead from the empty page to a full one. */
export interface EmptyStateStep {
  title: string;
  text: string;
}

interface EmptyStateProps {
  icon: IconName;
  title: string;
  children: ReactNode;
  /** The empty state's own action, in the kit's look (see `EmptyStateAction`). */
  action?: EmptyStateAction | undefined;
  /** Further actions, built by the caller; they follow `action`. */
  actions?: ReactNode;
  /**
   * What to do, step by step (board FullWidth, frame 7): beside the text where the empty state
   * is 1200 px wide, below that under it. A narrow place, a phone among them, leaves them out.
   */
  steps?: readonly EmptyStateStep[] | undefined;
  /** In a box among others (a dashboard's panel): the small centred field at every width. */
  compact?: boolean | undefined;
}

/**
 * Nothing here yet, or nothing found: one frame as wide as the list it stands in for, so the page
 * does not jump when the first entry comes, with the text at its left edge. It follows the width
 * of its own place: a narrow one gets a small centred field.
 */
export function EmptyState({
  icon,
  title,
  children,
  action,
  actions,
  steps,
  compact = false,
}: EmptyStateProps) {
  const titleId = useId();
  return (
    <section
      className={compact ? "empty-state empty-state--compact" : "empty-state"}
      aria-labelledby={titleId}
    >
      <div className="empty-state__frame">
        <div className="empty-state__main">
          <div className="empty-state__icon">
            <Icon name={icon} />
          </div>
          <h2 className="empty-state__title" id={titleId}>
            {title}
          </h2>
          <p className="empty-state__text">{children}</p>
          {action === undefined && actions === undefined ? null : (
            <div className="empty-state__actions">
              {action === undefined ? null : <ActionButton action={action} />}
              {actions}
            </div>
          )}
        </div>
        {steps === undefined ? null : (
          <ol className="empty-state__steps">
            {steps.map((step, index) => (
              <li key={step.title} className="empty-state__step">
                <span className="empty-state__number" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="empty-state__step-title">{step.title}</span>
                <span className="empty-state__step-text">{step.text}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function ActionButton({ action }: { action: EmptyStateAction }) {
  const variant = action.look ?? "primary";
  if (action.link !== undefined) {
    return action.link({
      className: buttonClass({ variant }),
      children: (
        <>
          {action.icon === undefined ? null : <Icon name={action.icon} />}
          {action.label}
        </>
      ),
    });
  }
  return (
    <Button variant={variant} icon={action.icon} onClick={action.onClick}>
      {action.label}
    </Button>
  );
}
