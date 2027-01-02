import { useEffect, useId, useRef, useState } from "react";
import type { Span } from "../../api/generated/shapes";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { TabPanel, Tabs } from "../../components/Tabs";
import { useI18n } from "../../i18n/i18n";
import { writeClipboard } from "../../lib/clipboard";
import { isComposingKey } from "../../lib/ime";
import { showToast } from "../../lib/toasts";
import { formatDuration, type TraceView, valueText } from "./model";
import { coversWaterfall } from "./sheet";
import "./trace.css";
import { Button } from "../../components/Button";
import { Disclosure } from "../../components/Disclosure";
import { Notice } from "../../components/Notice";
import { sizeObserver } from "../../lib/quietResizeObserver";

const TABS = ["attributes", "events", "links", "resource"] as const;
type DetailTab = (typeof TABS)[number];

/** What the page around the trace offers for a value or a linked trace; all optional. */
export interface SpanActions {
  /** Adds the value to the search as a tag (Explore). */
  filter?: ((key: string, value: string) => void) | undefined;
  /** Sets the dashboard variable to the value. */
  variable?: { name: string; set: (value: string) => void } | undefined;
  /** Opens another trace by its id (a span link). */
  openTrace?: ((traceId: string) => void) | undefined;
}

/**
 * One span in full (board frames 2 to 4): attributes, events with their time from the span's
 * start, links to spans of other traces, and the resource and instrumentation that recorded it.
 */
export function SpanDetail({
  span,
  trace,
  overlay = false,
  split = false,
  takesFocus = 0,
  id: ownId,
  actions,
  onClose,
}: {
  span: Span;
  trace: TraceView;
  /** Lies over the waterfall (a dashboard panel) instead of beside it. */
  overlay?: boolean | undefined;
  /** A part of the trace with a line to drag before it (SpanSplit.tsx); never over the bars. */
  split?: boolean | undefined;
  /** Its heading takes the focus on every new number but 0 (each time the keyboard asks for it). */
  takesFocus?: number | undefined;
  id?: string | undefined;
  actions: SpanActions;
  onClose: () => void;
}) {
  const { t } = useI18n();
  // Over the whole waterfall (the sheet of a narrow window, or the overlay of a panel no wider
  // than it, trace.css) the rows behind it cannot be seen: they are inert for as long, the sheet
  // takes the focus, and closing it gives the focus back to the span's row.
  const sheet = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = sheet.current;
    const behind = element?.previousElementSibling;
    if (split || element === null || !(behind instanceof HTMLElement)) {
      return;
    }
    // The focus is taken when the detail comes to cover the waterfall (as it opens, or as the
    // window narrows), not on every change of size after that: whoever has moved on to the
    // toolbar or the editor since stays there.
    let wasCovered = false;
    const check = () => {
      const covered = coversWaterfall(element, behind);
      behind.toggleAttribute("inert", covered);
      if (covered && !wasCovered && !element.contains(document.activeElement)) {
        element.focus();
      }
      wasCovered = covered;
    };
    check();
    // The window or the panel may change its width while the detail is open.
    const observer = typeof ResizeObserver === "undefined" ? undefined : sizeObserver(check);
    observer?.observe(element);
    observer?.observe(behind);
    return () => {
      observer?.disconnect();
      behind.removeAttribute("inert");
    };
  }, [split]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takesFocus > 0) {
      heading.current?.focus();
    }
  }, [takesFocus]);
  // The row takes the focus as the detail closes: it has to be reachable again by then.
  const close = () => {
    sheet.current?.previousElementSibling?.removeAttribute("inert");
    onClose();
  };
  return (
    <aside
      ref={sheet}
      id={ownId}
      tabIndex={-1}
      className={
        split
          ? "span-detail span-detail--split"
          : overlay
            ? "span-detail span-detail--overlay"
            : "span-detail"
      }
      aria-label={t("traces.span")}
      data-scroll-nested="the span's detail scrolls beside the waterfall; the trace around it scrolls only in a frame lower than the waterfall's least height"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !isComposingKey(event)) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="span-detail__head">
        <div className="span-detail__names">
          <p className="span-detail__kicker">{t("traces.span")}</p>
          <h3 className="span-detail__title" ref={heading} tabIndex={-1}>
            {span.service}: {span.operation}
          </h3>
        </div>
        {span.status === "error" ? <span className="trace-error">{t("traces.error")}</span> : null}
        <IconButton icon="close" label={t("admin.common.close")} onClick={close} />
      </div>
      <SpanFacts span={span} trace={trace} actions={actions} tabs={split ? "small" : "row"} />
    </aside>
  );
}

/** What there is to say about a span, below its name: facts, its error, and the four tabs. */
export function SpanFacts({
  span,
  trace,
  actions,
  tabs,
}: {
  span: Span;
  trace: TraceView;
  actions: SpanActions;
  /** How the four tabs look: a row, a smaller one beside the waterfall, one select in a sheet. */
  tabs: "row" | "small" | "select";
}) {
  const { t, language } = useI18n();
  const id = useId();
  const [tab, setTab] = useState<DetailTab>("attributes");
  const parent = trace.spans.find((other) => other.spanId === span.parentSpanId);
  const counts: Record<DetailTab, number | null> = {
    attributes: Object.keys(span.attributes).length,
    events: span.events.length,
    links: span.links.length,
    resource: null,
  };
  return (
    <>
      <dl className="trace-facts">
        <div>
          <dt>{t("traces.duration")}</dt>
          <dd>{formatDuration(span.duration, language)}</dd>
        </div>
        <div>
          <dt>{t("traces.from")}</dt>
          <dd>{formatDuration(span.start - trace.start, language)}</dd>
        </div>
        <div>
          <dt>{t("traces.kind")}</dt>
          <dd>{span.kind}</dd>
        </div>
        <div>
          <dt>{t("traces.spanId")}</dt>
          <dd className="trace-mono">{span.spanId}</dd>
        </div>
        {span.parentSpanId === undefined ? null : (
          <div>
            <dt>{t("traces.parent")}</dt>
            <dd>
              {parent === undefined
                ? t("traces.parentMissing")
                : `${parent.service}: ${parent.operation}`}
            </dd>
          </div>
        )}
      </dl>
      {span.status === "error" && span.statusMessage !== undefined ? (
        <Notice tone="danger">{span.statusMessage}</Notice>
      ) : null}
      <Tabs
        label={t("traces.span")}
        idBase={id}
        size={tabs === "small" ? "small" : "medium"}
        asSelect={tabs === "select"}
        tabs={TABS.map((name) => ({
          key: name,
          label: t(`traces.tab.${name}`),
          count: counts[name] ?? undefined,
        }))}
        value={tab}
        onChange={setTab}
      />
      <TabPanel
        idBase={id}
        value={tab}
        label={tabs === "select" ? t(`traces.tab.${tab}`) : undefined}
      >
        <div className="span-detail__panel">
          {tab === "attributes" ? (
            <KeyValues values={span.attributes} actions={actions} empty={t("traces.none")} />
          ) : null}
          {tab === "events" ? <Events span={span} /> : null}
          {tab === "links" ? <Links span={span} actions={actions} /> : null}
          {tab === "resource" ? (
            <>
              <h4 className="span-detail__section">{t("traces.resource")}</h4>
              <KeyValues
                values={{ "service.name": span.service, ...(span.resource ?? {}) }}
                actions={actions}
                empty={t("traces.none")}
              />
              {span.scope === undefined ? null : (
                <>
                  <h4 className="span-detail__section">{t("traces.scope")}</h4>
                  <KeyValues
                    values={{
                      "scope.name": span.scope.name,
                      ...(span.scope.version === undefined
                        ? {}
                        : { "scope.version": span.scope.version }),
                    }}
                    actions={{}}
                    empty=""
                  />
                </>
              )}
            </>
          ) : null}
        </div>
      </TabPanel>
    </>
  );
}

function KeyValues({
  values,
  actions,
  empty,
}: {
  values: Record<string, unknown>;
  actions: SpanActions;
  empty: string;
}) {
  const { t } = useI18n();
  const entries = Object.entries(values);
  if (entries.length === 0) {
    return <p className="span-detail__empty">{empty}</p>;
  }
  return (
    <dl className="span-kv">
      {entries.map(([key, value]) => {
        const text = valueText(value);
        const { filter, variable } = actions;
        return (
          <div key={key} className="span-kv__row">
            <dt>{key}</dt>
            <dd>
              <span className="span-kv__value">{text}</span>
              <span className="span-kv__actions">
                {filter === undefined ? null : (
                  <IconButton
                    className="span-kv__action"
                    icon="filter"
                    label={t("traces.filterBy", { key })}
                    onClick={() => filter(key, text)}
                  />
                )}
                {variable === undefined ? null : (
                  <IconButton
                    className="span-kv__action"
                    icon="pin"
                    label={t("panels.variable.setTo", { name: variable.name, value: text })}
                    onClick={() => variable.set(text)}
                  />
                )}
                <IconButton
                  className="span-kv__action"
                  icon="copy"
                  label={t("traces.copy", { key })}
                  onClick={() =>
                    void writeClipboard(text).then((done) => {
                      if (done) showToast({ message: t("access.copied") });
                    })
                  }
                />
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Events({ span }: { span: Span }) {
  const { t, language } = useI18n();
  if (span.events.length === 0) {
    return <p className="span-detail__empty">{t("traces.none")}</p>;
  }
  return (
    <>
      {span.events.map((event, index) => {
        const { "exception.stacktrace": stack, ...rest } = event.attributes;
        const lines = typeof stack === "string" ? stack.split("\n").length : 0;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: events have no id; their order is fixed
          <div key={index} className="span-event">
            <div className="span-event__head">
              <span>{event.name}</span>
              <span className="span-event__at">
                +{formatDuration(event.time - span.start, language)}
              </span>
            </div>
            {Object.keys(rest).length === 0 ? null : (
              <KeyValues values={rest} actions={{}} empty="" />
            )}
            {typeof stack === "string" ? (
              <Disclosure className="span-stack" summary={t("traces.stack", { lines })}>
                <pre>{stack}</pre>
              </Disclosure>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

function Links({ span, actions }: { span: Span; actions: SpanActions }) {
  const { t } = useI18n();
  if (span.links.length === 0) {
    return <p className="span-detail__empty">{t("traces.none")}</p>;
  }
  return (
    <>
      {span.links.map((link) => {
        const { openTrace } = actions;
        const other = link.traceId !== span.traceId;
        return (
          <div key={`${link.traceId}:${link.spanId}`} className="span-link">
            <dl className="trace-facts">
              <div>
                <dt>{t("analysis.shape.trace")}</dt>
                <dd className="trace-mono">{link.traceId}</dd>
              </div>
              <div>
                <dt>{t("traces.span")}</dt>
                <dd className="trace-mono">{link.spanId}</dd>
              </div>
            </dl>
            {Object.keys(link.attributes).length === 0 ? null : (
              <KeyValues values={link.attributes} actions={{}} empty="" />
            )}
            {other && openTrace !== undefined ? (
              <div>
                <Button size="small" onClick={() => openTrace(link.traceId)}>
                  <Icon name="external" />
                  {t("traces.openLinked")}
                </Button>
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
