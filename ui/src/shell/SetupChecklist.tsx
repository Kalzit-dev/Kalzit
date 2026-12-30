import { Link } from "@tanstack/react-router";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { Button, buttonClass } from "../components/Button";
import { Icon } from "../components/Icon";
import { IconButton } from "../components/IconButton";
import { useI18n } from "../i18n/i18n";
import { useSetupGivesWay } from "./setupFit";
import { dismissSetup, isSetupDismissed, useSetupSteps } from "./setupSteps";
import "./shellUx.css";

/**
 * A card with the organization's first steps: add a data source, create a dashboard, invite a
 * colleague. Each step is checked from real data; the card leaves once all are done or when the
 * user hides it. It sits at the bottom of the sidebar, or on the start page where the sidebar is
 * the icon rail or a drawer. In the sidebar it is one line with its progress on every page but
 * Start (`quiet`), and on Start too when the navigation above it runs short of height (`fitRef`);
 * a click opens it.
 */
export function SetupChecklist({
  userId,
  orgId,
  placement,
  quiet = false,
  fitRef,
}: {
  userId: string;
  orgId: string;
  placement: "sidebar" | "page";
  /** One line until it is opened by hand: beside a page that is about something else. */
  quiet?: boolean;
  /** The navigation the sidebar card gives way to when the height runs short. */
  fitRef?: RefObject<HTMLElement | null> | undefined;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const [dismissed, setDismissed] = useState(() => isSetupDismissed(userId, orgId));
  const [opened, setOpened] = useState(false);
  // After a fold or unfold, the focus goes to the button of the other form, not to the page.
  const [moveFocus, setMoveFocus] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const { steps } = useSetupSteps(orgId, !dismissed);
  const visible = !dismissed && steps !== undefined && steps.some((step) => !step.done);
  // Measured on the full card, so only where that is what shows without a shortage.
  const noRoom = useSetupGivesWay(fitRef, cardRef, placement === "sidebar" && visible && !quiet);
  const short = quiet || noRoom;
  // Opened by hand only while it folds by itself: once the full card shows again without that, the
  // next shortage or page folds it.
  useEffect(() => {
    if (!short) setOpened(false);
  }, [short]);
  useEffect(() => {
    if (moveFocus) {
      toggleRef.current?.focus();
      setMoveFocus(false);
    }
  }, [moveFocus]);
  const complete = steps !== undefined && steps.length > 0 && steps.every((step) => step.done);
  // Once everything is done, the card is gone for good and asks the server nothing more.
  useEffect(() => {
    if (complete) {
      dismissSetup(userId, orgId);
      setDismissed(true);
    }
  }, [complete, userId, orgId]);
  if (dismissed || steps === undefined || steps.length === 0) {
    return null;
  }
  const done = steps.filter((step) => step.done).length;
  const next = steps.find((step) => !step.done);
  if (next === undefined) {
    return null;
  }

  function dismiss() {
    dismissSetup(userId, orgId);
    setDismissed(true);
  }

  const close = (
    <button
      type="button"
      className="setup__close"
      aria-label={t("shell.setup.dismiss")}
      title={t("shell.setup.dismiss")}
      onClick={dismiss}
    >
      <Icon name="close" />
    </button>
  );

  // One line with the progress; a click opens the card.
  if (short && !opened) {
    return (
      <section
        ref={cardRef}
        className={`setup setup--${placement} setup--folded`}
        aria-labelledby={titleId}
      >
        <Button
          variant="ghost"
          className="setup__unfold"
          icon="checklist"
          iconEnd="chevronUp"
          aria-expanded={false}
          aria-describedby={`${titleId}-progress`}
          ref={toggleRef}
          onClick={() => {
            setOpened(true);
            setMoveFocus(true);
          }}
        >
          <span id={titleId} className="setup__unfold-label">
            {t("shell.setup.title")}
          </span>
          <span className="setup__count" aria-hidden="true">
            {t("shell.setup.count", { done, total: steps.length })}
          </span>
        </Button>
        <span id={`${titleId}-progress`} className="visually-hidden">
          {t("shell.setup.progress", { done, total: steps.length })}
        </span>
        {close}
      </section>
    );
  }

  return (
    <section ref={cardRef} className={`setup setup--${placement}`} aria-labelledby={titleId}>
      <div className="setup__header">
        <span className="setup__tile" aria-hidden="true">
          <Icon name="checklist" />
        </span>
        <span className="setup__header-actions">
          {short ? (
            <IconButton
              icon="chevronDown"
              label={t("shell.setup.fold")}
              className="setup__fold"
              aria-expanded={true}
              ref={toggleRef}
              onClick={() => {
                setOpened(false);
                setMoveFocus(true);
              }}
            />
          ) : null}
          {close}
        </span>
      </div>
      <h2 id={titleId} className="setup__title">
        {t("shell.setup.title")}
      </h2>
      <p className="setup__progress">{t("shell.setup.progress", { done, total: steps.length })}</p>
      <ul className="setup__steps">
        {steps.map((step) => (
          <li key={step.key} className="setup__step" data-done={step.done ? "" : undefined}>
            <span className="setup__mark" aria-hidden="true">
              {step.done ? <Icon name="check" /> : null}
            </span>
            <span className="setup__label">
              {t(step.label)}
              <span className="visually-hidden">
                {t(step.done ? "shell.setup.stepDone" : "shell.setup.stepOpen")}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <Link
        to={next.to}
        search={next.search ?? {}}
        className={buttonClass({ variant: "ghost", className: "setup__action" })}
      >
        {t(next.action)}
      </Link>
    </section>
  );
}
