import { type ReactNode, useState } from "react";
import { type MessageKey, useI18n } from "../i18n/i18n";
import { Icon, type IconName } from "./Icon";
import { IconButton } from "./IconButton";
import { SegmentedControl } from "./SegmentedControl";
import { Skeleton } from "./Skeleton";
import { useScrollStop } from "./useScrollStop";
import "./resultFrame.css";

export type ResultState = "ready" | "loading" | "empty" | "error" | "withheld";

/** What stands in place of a result, where the caller has no better words. */
const MESSAGES: Record<Exclude<ResultState, "ready" | "loading">, [MessageKey, IconName | null]> = {
  empty: ["common.result.empty", null],
  error: ["common.result.error", "alert"],
  withheld: ["common.result.withheld", "lock"],
};

export interface ResultFrameProps<V extends string = string> {
  /** Names the figure, with its shape and size ("Ergebnis: Tabelle, 5 Zeilen"). Not shown. */
  label: string;
  /** What the colors of a chart mean, at the start of the head. */
  legend?: ReactNode;
  /** The ways to look at it, as a small choice in the head ("Zeitreihe", "Tabelle"). */
  views?: readonly { id: V; label: string }[] | undefined;
  /** The view that shows, one of `views`. */
  view?: V | undefined;
  /**
   * Another view was chosen. It may be called while the result loads: the choice then applies to
   * the result that is coming.
   */
  onView?: ((view: V) => void) | undefined;
  /** Shows the button that opens the result large; without a result it says why it does nothing. */
  onEnlarge?: (() => void) | undefined;
  /**
   * A line under the result: what was cut, how to get more rows. It stays while more loads, and
   * goes when the result is withheld.
   */
  note?: ReactNode;
  /** `auto` (default) is as high as a table; a chart and a canvas have a height of their own. */
  height?: "auto" | "chart" | "canvas";
  /** `pane` fills the place beside the text, without a frame. */
  variant?: "inline" | "pane";
  /** What stands in the frame: the result, or why there is none (yet). */
  state?: ResultState;
  /** In place of the usual words when it is empty, failed or withheld. */
  message?: ReactNode;
  /** The result itself; it scrolls inside itself where it is wider than the frame. */
  children?: ReactNode;
}

/**
 * A result in running text (board Ask091, K3): a table, chart or graph in one frame, with a quiet
 * head for its legend and views, and a note below. No title: the words around it say what it is.
 * With the height of a chart or a canvas it keeps that height in every state, so nothing below it
 * jumps; `auto` is as high as what stands in it. The head and the note stay while it loads: the
 * button that asked for another view or more rows keeps the focus. A head that showed stays when
 * nothing came or it failed, so the way back to the other view is still there.
 */
export function ResultFrame<V extends string = string>({
  label,
  legend,
  views,
  view,
  onView,
  onEnlarge,
  note,
  height = "auto",
  variant = "inline",
  state = "ready",
  message,
  children,
}: ResultFrameProps<V>) {
  const { t } = useI18n();
  // Only a pane scrolls here; Tab reaches it while it does.
  const { ref, stop } = useScrollStop({ text: true, name: { label } });
  const choice = views !== undefined && views.length > 1 && view !== undefined;
  const loading = state === "loading";
  const parts = legend !== undefined || choice || onEnlarge !== undefined;
  const coming = state === "ready" || loading;
  // Without a result there is no head, unless it showed already and may hold the focus.
  const [had, setHad] = useState(false);
  const has = parts && (coming || (had && state !== "withheld"));
  if (has !== had) {
    setHad(has);
  }
  const reason = loading
    ? "common.result.loading"
    : state === "ready"
      ? undefined
      : MESSAGES[state][0];
  return (
    <figure
      className={`result-frame result-frame--${variant} result-frame--${height}`}
      aria-label={label}
      aria-busy={loading || undefined}
    >
      {has ? (
        <div className="result-frame__head">
          <div className="result-frame__legend">{legend}</div>
          <div className="result-frame__controls">
            {choice ? (
              <div className="result-frame__views">
                <SegmentedControl
                  size="small"
                  label={t("common.result.view")}
                  value={view}
                  options={views.map(({ id, label: words }) => ({ value: id, label: words }))}
                  onChange={(next) => onView?.(next)}
                />
              </div>
            ) : null}
            {onEnlarge === undefined ? null : (
              <IconButton
                icon="expand"
                label={t("common.result.enlarge")}
                disabledReason={reason === undefined ? undefined : t(reason)}
                onClick={onEnlarge}
              />
            )}
          </div>
        </div>
      ) : null}
      <div
        ref={variant === "pane" ? ref : undefined}
        className="result-frame__body"
        {...(variant === "pane" ? stop : {})}
      >
        {state === "ready" ? (
          children
        ) : loading ? (
          <div className="result-frame__loading">
            <Skeleton variant={height === "auto" ? "lines" : "panel"} lines={4} />
          </div>
        ) : (
          <Message state={state}>{message}</Message>
        )}
      </div>
      {note === undefined || note === null || state === "withheld" ? null : (
        <div className="result-frame__note">{note}</div>
      )}
    </figure>
  );
}

function Message({ state, children }: { state: keyof typeof MESSAGES; children: ReactNode }) {
  const { t } = useI18n();
  const [key, icon] = MESSAGES[state];
  return (
    <div
      className={`result-frame__message result-frame__message--${state}`}
      // A failure is said at once, a hint in its turn.
      role={state === "error" ? "alert" : "status"}
    >
      {icon === null ? null : <Icon name={icon} />}
      <div className="result-frame__words">{children ?? t(key)}</div>
    </div>
  );
}
