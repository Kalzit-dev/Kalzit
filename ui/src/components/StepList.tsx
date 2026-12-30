import { createContext, type ReactNode, use, useState } from "react";
import { type MessageKey, useI18n } from "../i18n/i18n";
import { Disclosure } from "./Disclosure";
import { Icon, type IconName } from "./Icon";
import "./stepList.css";

export type StepStatus = "done" | "running" | "failed" | "waiting" | "stopped";

/** The word read before each step: the mark alone says nothing to a screen reader. */
const WORDS: Record<StepStatus, MessageKey> = {
  done: "common.step.done",
  running: "common.step.running",
  failed: "common.step.failed",
  waiting: "common.step.waiting",
  stopped: "common.step.stopped",
};

/** The marks; a step that waits has an empty ring (stepList.css). */
const MARKS: Record<Exclude<StepStatus, "waiting" | "running">, IconName> = {
  done: "check",
  failed: "alert",
  stopped: "minus",
};

/** Whether the list around a step announces its changes. */
const LiveContext = createContext(false);

export interface StepListProps {
  /** The list's accessible name, when no heading or line right before it names it. */
  label?: string | undefined;
  /**
   * New steps and changed states are announced politely while something runs, each as a whole step:
   * its state, its words and its facts, so `meta` may not tick meanwhile. Off where the page
   * announces them itself, or nothing would be said once but twice.
   */
  live?: boolean;
  /** `Step`s. */
  children: ReactNode;
}

/** What was done, one after the other (board Ask091, K5): schema read, query run, answer written. */
export function StepList({ label, live = false, children }: StepListProps) {
  return (
    <ol
      className="step-list"
      aria-label={label}
      aria-live={live ? "polite" : undefined}
      aria-relevant={live ? "additions text" : undefined}
    >
      <LiveContext value={live}>{children}</LiveContext>
    </ol>
  );
}

export interface StepProps {
  /** How far the step is; its sign and the word that is read out. */
  status: StepStatus;
  /** What the step does, in words ("Schema gelesen"). */
  title: ReactNode;
  /**
   * Quiet facts after it ("3 Tabellen, 0,2 s"). Never a running clock or counter: in a `live` list
   * every change of it reads the whole step out again. Set it once, when the step is done.
   */
  meta?: ReactNode;
  /** Details that fold open: what failed, what was read. Open from the start for a failed step. */
  children?: ReactNode;
}

/** One step of a `StepList`: a mark, the words, its facts and details that fold open. */
export function Step({ status, title, meta, children }: StepProps) {
  const { t } = useI18n();
  const live = use(LiveContext);
  // Until someone opens or closes it, a step that fails shows why by itself.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const words = (
    <>
      <span className="visually-hidden">{`${t(WORDS[status])}:`}</span> {title}
    </>
  );
  return (
    // Read whole when its state changes: "done" alone would not say what is done.
    <li className={`step-item step-item--${status}`} aria-atomic={live ? true : undefined}>
      <span className="step-item__mark" aria-hidden="true">
        {status === "waiting" ? null : status === "running" ? (
          <Icon name="refresh" className="icon--busy" />
        ) : (
          <Icon name={MARKS[status]} />
        )}
      </span>
      {children === undefined || children === null || children === false ? (
        <span className="step-item__text">
          {words} {meta === undefined ? null : <span className="step-item__meta">{meta}</span>}
        </span>
      ) : (
        <Disclosure
          variant="line"
          className="step-item__details"
          summary={words}
          meta={meta}
          open={toggled ?? status === "failed"}
          onToggle={setToggled}
        >
          {children}
        </Disclosure>
      )}
    </li>
  );
}
