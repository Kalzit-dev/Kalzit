import { type HTMLAttributes, type ReactNode, type Ref, useId, useState } from "react";
import { useI18n } from "../i18n/i18n";
import { Badge } from "./Badge";
import { Button, buttonClass } from "./Button";
import { Card } from "./Card";
import { CutText } from "./CutText";
import type { LinkLook } from "./FitList";
import { returnWhenRemoved } from "./focusReturn";
import { Skeleton } from "./Skeleton";
import { StartBlockHead } from "./startBlockHead";
import { ToolbarMenu, type ToolbarMenuEntry } from "./ToolbarMenu";
import "./startBlock.css";

/** What a block shows in place of its content, or (`offline`) beside it. */
export type StartBlockState =
  | { kind: "loading" }
  /** One sentence that says how something gets here, and at most one link. */
  | { kind: "empty"; text: string; link?: { label: string; draw: LinkLook } | undefined }
  /** The reason in plain words; `retrying` while it is asked again. */
  | {
      kind: "error";
      text: string;
      onRetry?: (() => void) | undefined;
      retrying?: boolean | undefined;
    }
  /**
   * What the block shows is gone or closed to the person. The kit's own sentence names neither
   * title nor source nor reason, and the caller gives the block's own name as its title.
   */
  | { kind: "missing"; onRemove?: (() => void) | undefined }
  /** No connection: the last content stays, quieter, with the time it is from, as shown. */
  | { kind: "offline"; time: string };

export interface StartBlockProps
  extends Omit<HTMLAttributes<HTMLElement>, "className" | "title" | "children"> {
  /** The block's name, which also names its section; one line, cut with an ellipsis. */
  title: string;
  /** The heading level of the title within the page. */
  titleAs?: "h2" | "h3";
  /** How many the block is about, beside its title. */
  count?: number | undefined;
  /** At the end of the title line: a small control or a quiet fact. */
  headerEnd?: ReactNode;
  /** The block's menu; without entries there is none. */
  entries?: readonly ToolbarMenuEntry[] | undefined;
  /** What shows in place of the content, or that it is from before the connection was lost. */
  state?: StartBlockState | undefined;
  /** Text and controls straight in the block get its inset; rows bring their own. */
  padded?: boolean;
  /** Further classes for the place it sits in (layout only, never a new look). */
  className?: string | undefined;
  /** The block's section. */
  ref?: Ref<HTMLElement>;
  /** The content: a `FitList`, a figure, a text. */
  children?: ReactNode;
}

/**
 * One block of the Start page: a card as high as its place, with a title line that never wraps,
 * its content below, and the states every block shares. A block loads and fails on its own; its
 * neighbours know nothing of it. A list in it is a `FitList`.
 */
export function StartBlock({
  title,
  titleAs: Title = "h2",
  count,
  headerEnd,
  entries,
  state,
  padded = false,
  className,
  children,
  ...rest
}: StartBlockProps) {
  const { t } = useI18n();
  const titleId = useId();
  const [head, setHead] = useState<HTMLElement | null>(null);
  const replaced = state !== undefined && state.kind !== "offline";
  return (
    <Card
      className={className === undefined ? "start-block" : `start-block ${className}`}
      aria-labelledby={titleId}
      aria-busy={state?.kind === "loading" || undefined}
      data-layout-fill="as high as its place in the grid"
      {...rest}
    >
      <div className="start-block__head">
        <Title className="start-block__title" id={titleId}>
          <CutText className="start-block__name" text={title} />
        </Title>
        {count === undefined ? null : <Badge tone="quiet">{count}</Badge>}
        <span className="start-block__end">
          <span className="start-block__more" ref={setHead} />
          {headerEnd}
          {entries === undefined || entries.length === 0 ? null : (
            <ToolbarMenu
              className="start-block__menu"
              label={t("common.startBlock.menu", { title })}
              icon="more"
              entries={entries}
            />
          )}
        </span>
      </div>
      {replaced ? (
        <div className="start-block__state">
          <StateContent state={state} />
        </div>
      ) : (
        <div
          className={padded ? "start-block__body start-block__body--padded" : "start-block__body"}
          data-offline={state === undefined ? undefined : ""}
        >
          <StartBlockHead value={head}>{children}</StartBlockHead>
        </div>
      )}
      {state?.kind === "offline" ? (
        <p className="start-block__offline">
          {t("common.startBlock.offline", { time: state.time })}
        </p>
      ) : null}
    </Card>
  );
}

function StateContent({ state }: { state: Exclude<StartBlockState, { kind: "offline" }> }) {
  const { t } = useI18n();
  if (state.kind === "loading") {
    return <Skeleton lines={3} />;
  }
  if (state.kind === "empty") {
    return (
      <>
        <p className="start-block__text">{state.text}</p>
        {state.link?.draw({
          className: buttonClass({ variant: "link" }),
          children: state.link.label,
        })}
      </>
    );
  }
  if (state.kind === "error") {
    return (
      <>
        <p className="start-block__text">{state.text}</p>
        {state.onRetry === undefined ? null : (
          <Button
            ref={returnWhenRemoved}
            size="small"
            loading={state.retrying === true}
            onClick={state.onRetry}
          >
            {t("common.retry")}
          </Button>
        )}
      </>
    );
  }
  return (
    <>
      <p className="start-block__text">{t("common.startBlock.missing")}</p>
      {state.onRemove === undefined ? null : (
        <Button ref={returnWhenRemoved} size="small" onClick={state.onRemove}>
          {t("common.startBlock.remove")}
        </Button>
      )}
    </>
  );
}
