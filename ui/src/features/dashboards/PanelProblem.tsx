import { Link } from "@tanstack/react-router";
import { type PointerEvent, useEffect, useId, useRef, useState } from "react";
import { BadgeButton } from "../../components/Badge";
import { Button } from "../../components/Button";
import { Disclosure } from "../../components/Disclosure";
import { Icon } from "../../components/Icon";
import { Popover } from "../../components/Popover";
import { useScrollStop } from "../../components/useScrollStop";
import { useI18n } from "../../i18n/i18n";
import {
  PANEL_ERRORS_ANCHOR,
  PANEL_ERRORS_PAGE,
  type PanelProblem,
  problemsText,
} from "./ui/panelProblems";
import "./dashboards.css";

/** How long the pointer rests on the marker before its details open, and leaves before they go. */
const HOVER_OPEN_MS = 250;
const HOVER_CLOSE_MS = 300;

/**
 * The calm error marker in a panel's header (docs/design/blueprint/Panels.dc.html, frame 3 and
 * decision 5): a warning sign, with "As of 09:41" when the panel still shows its last result, or
 * "Query B missing" when one of several queries failed. Its details open on hover and on click
 * in a small popover: the plain sentence first, the server's own text folded under "Technical
 * details", with Copy, Try again, Inspect and the handbook. The state colour is only in the sign
 * and the word, never on the card.
 */
export function PanelProblemMarker({
  title,
  label,
  summary,
  problems,
  queries,
  onRetry,
  retrying,
  onInspect,
}: {
  /** The panel's title, for the accessible names. */
  title: string;
  /** The word beside the sign ("As of 09:41"); none when the body already says it failed. */
  label: string | null;
  /** The first line of the details. */
  summary: string;
  problems: readonly PanelProblem[];
  /** How many queries the panel ran: with more than one, each problem names its query. */
  queries: number;
  onRetry?: (() => void) | undefined;
  /** The queries are running again: Try again waits. */
  retrying: boolean;
  onInspect?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // Opened by a click or a key it stays until closed, and the focus moves into it; opened by hover
  // it goes when the pointer leaves, and the focus stays where it is.
  const [pinned, setPinned] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const [copied, setCopied] = useState<string | null>(null);
  const { ref: detailRef, stop: detailStop } = useScrollStop({
    text: true,
    name: { label: t("dashboards.panelError.details") },
  });

  const clearTimer = () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  // A hover timer never outlives the marker.
  useEffect(
    () => () => {
      if (timer.current !== undefined) window.clearTimeout(timer.current);
    },
    [],
  );

  function close() {
    clearTimer();
    setPinned(false);
    setOpen(false);
    setCopied(null);
  }

  function hoverOpen(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    clearTimer();
    if (open) return;
    timer.current = window.setTimeout(() => setOpen(true), HOVER_OPEN_MS);
  }

  function hoverClose(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    clearTimer();
    if (pinned) return;
    timer.current = window.setTimeout(close, HOVER_CLOSE_MS);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(problemsText(t, problems));
      setCopied(t("dashboards.panelError.copied"));
    } catch {
      setCopied(t("dashboards.panelError.copyFailed"));
    }
  }

  const several = problems.length > 1 || queries > 1;
  const detail = problems.some((problem) => problem.detail !== "");
  // Without the source's words (no read rights on it) there is only the request id: nothing to copy.
  const copyable = detail && !problems.some((problem) => problem.withheld === true);
  // Presses in the popover are its own: they neither start a panel drag nor select the panel.
  const keep = (event: PointerEvent) => {
    event.stopPropagation();
    event.nativeEvent.stopPropagation();
  };

  return (
    <span className="panel-problem__anchor" data-no-image="">
      <BadgeButton
        ref={buttonRef}
        tone="warning"
        target="text"
        bare
        aria-label={t("dashboards.panelError.marker", { title })}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerEnter={hoverOpen}
        onPointerLeave={hoverClose}
        onClick={() => {
          clearTimer();
          if (open && pinned) {
            close();
            return;
          }
          setPinned(true);
          setOpen(true);
        }}
      >
        <Icon name="alert" />
        {label === null ? null : (
          <span className="panel-problem__label truncate" title={label}>
            {label}
          </span>
        )}
      </BadgeButton>
      <Popover
        open={open}
        id={popoverId}
        anchorRef={buttonRef}
        onClose={close}
        title={
          <>
            <span className="visually-hidden">
              {t("dashboards.panelError.dialog", { title })}:{" "}
            </span>
            {summary}
          </>
        }
        align="start"
        detached
        closesOnMove
        takesFocus={pinned}
        onPointerDown={keep}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") clearTimer();
        }}
        onPointerLeave={hoverClose}
      >
        <div className="panel-problem">
          <ul className="panel-problem__list">
            {problems.map((problem) => (
              <li key={problem.refId ?? "request"}>
                {several && problem.refId !== undefined ? (
                  <span className="panel-problem__ref">
                    {t("dashboards.inspect.query", { refId: problem.refId })}
                  </span>
                ) : null}
                <span>{problem.plain}</span>
              </li>
            ))}
          </ul>
          {detail ? (
            <Disclosure
              className="panel-problem__details"
              summary={t("dashboards.panelError.details")}
            >
              <pre ref={detailRef} className="panel-problem__detail" {...detailStop}>
                {problems
                  .filter((problem) => problem.detail !== "")
                  .map((problem) =>
                    several && problem.refId !== undefined
                      ? `${t("dashboards.inspect.query", { refId: problem.refId })}\n${problem.detail}`
                      : problem.detail,
                  )
                  .join("\n\n")}
              </pre>
            </Disclosure>
          ) : null}
          <div className="panel-problem__actions">
            {onRetry === undefined ? null : (
              <Button
                size="small"
                disabled={retrying}
                onClick={() => {
                  close();
                  onRetry();
                }}
              >
                {t("common.retry")}
              </Button>
            )}
            {onInspect === undefined ? null : (
              <Button
                variant="ghost"
                size="small"
                onClick={() => {
                  close();
                  onInspect();
                }}
              >
                {t("dashboards.panel.inspect")}
              </Button>
            )}
            {copyable ? (
              <Button variant="ghost" size="small" icon="copy" onClick={() => void copy()}>
                {t("dashboards.panelError.copy")}
              </Button>
            ) : null}
            <Link
              className="panel-problem__help"
              to="/handbook/$page"
              params={{ page: PANEL_ERRORS_PAGE }}
              hash={PANEL_ERRORS_ANCHOR}
              onClick={close}
            >
              {t("dashboards.panelError.handbook")}
            </Link>
          </div>
          <p className="panel-problem__copied" role="status">
            {copied}
          </p>
        </div>
      </Popover>
    </span>
  );
}

/**
 * A panel whose queries failed and that has no earlier result to show (frame 3, "Fehler"): the
 * sign, one sentence heading, one plain sentence, Try again and Inspect, quiet and centred in the
 * body. The server's own words are in the header marker's details and under Inspect.
 */
export function PanelFailed({
  problems,
  onRetry,
  retrying,
  onInspect,
}: {
  problems: readonly PanelProblem[];
  onRetry?: (() => void) | undefined;
  retrying: boolean;
  onInspect?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const [first] = problems;
  const text =
    problems.length > 1
      ? t("dashboards.panelError.manyFailed", { count: String(problems.length) })
      : (first?.plain ?? "");
  return (
    <div className="panel-state" role="status">
      <Icon name="alert" />
      <p className="panel-state__title">{t("dashboards.panelError.title")}</p>
      {text === "" ? null : <p className="panel-state__text">{text}</p>}
      {onRetry === undefined && onInspect === undefined ? null : (
        <div className="panel-state__actions" data-no-image="">
          {onRetry === undefined ? null : (
            <Button size="small" onClick={onRetry} disabled={retrying}>
              {t("common.retry")}
            </Button>
          )}
          {onInspect === undefined ? null : (
            <Button variant="ghost" size="small" onClick={onInspect}>
              {t("dashboards.panel.inspect")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
