import { type ReactNode, useId } from "react";
import { Button } from "../../../components/Button";
import { EmptyState } from "../../../components/EmptyState";
import { Notice } from "../../../components/Notice";
import { PageHeader } from "../../../components/PageHeader";
import { type MessageKey, useI18n } from "../../../i18n/i18n";
import { useDocumentTitle } from "../../../lib/useDocumentTitle";
import { usePublishCrumbTitle } from "../../../shell/crumbTitle";
import { errorText } from "../errors";
import { useEmbeddedSection } from "../sections";
import "../admin.css";

/**
 * One administration section, a page of its own: its heading (the page's h1), a lead line, actions on the right, then the content.
 * `allowed` false shows "No access" instead (someone who followed a link without the permission);
 * `undefined` while permissions load shows nothing, so the content never flashes.
 */
export function Section({
  title,
  heading,
  back,
  lead,
  leadText,
  help,
  tabs,
  actions,
  allowed,
  children,
}: {
  title: MessageKey;
  /** Shown instead of the title, such as the name of the team on its page. */
  heading?: string | undefined;
  /** A link back to the list above this page. */
  back?: ReactNode;
  lead?: MessageKey;
  /** A lead line with values in it, in place of `lead`. */
  leadText?: ReactNode;
  /**
   * A `HandbookLink` at the end of the lead. A section with it has the kit's `PageHeader`; the
   * other sections follow page by page, then the header written out below goes.
   */
  help?: ReactNode;
  /** Below the header, before the content: a page's tabs. */
  tabs?: ReactNode;
  actions?: ReactNode;
  allowed: boolean | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const embedded = useEmbeddedSection();
  // A tab of the organization detail (`AdminScope`): the detail page owns the title, the
  // breadcrumbs and the heading; the section brings its actions and its content.
  useDocumentTitle(embedded ? undefined : title);
  usePublishCrumbTitle(heading, !embedded);
  if (embedded) {
    return (
      <div className="admin-section__embedded">
        {allowed === false ? (
          <EmptyState icon="lock" title={t("admin.forbidden.title")}>
            {t("admin.forbidden.section")}
          </EmptyState>
        ) : allowed === undefined ? null : (
          <>
            {back}
            {help === undefined ? null : <p className="page__lead">{help}</p>}
            {actions === undefined ? null : (
              <div className="admin-section__actions" data-layout="row">
                {actions}
              </div>
            )}
            {tabs}
            {children}
          </>
        )}
      </div>
    );
  }
  // The page keeps its heading while permissions load and when the section is not open to the
  // user, so it never lacks an h1.
  if (allowed === undefined || !allowed) {
    return (
      <section className="admin-section" aria-labelledby={titleId}>
        <div className="admin-section__heading">
          <h1 id={titleId}>{heading ?? t(title)}</h1>
        </div>
        {allowed === false ? (
          <EmptyState icon="lock" title={t("admin.forbidden.title")}>
            {t("admin.forbidden.section")}
          </EmptyState>
        ) : null}
      </section>
    );
  }
  if (help !== undefined) {
    return (
      <section className="admin-section" aria-labelledby={titleId}>
        <PageHeader
          title={heading ?? t(title)}
          titleId={titleId}
          lead={leadText ?? (lead === undefined ? undefined : t(lead))}
          help={help}
          back={back}
          action={actions}
        />
        {tabs}
        {children}
      </section>
    );
  }
  return (
    <section className="admin-section" aria-labelledby={titleId}>
      {/* The back link sits above the header row, so the actions line up with the heading. */}
      <div className="admin-section__top">
        {back}
        {/* data-layout: the layout rules of the e2e checks (e2e/support/layout-rules.ts). */}
        <div className="admin-section__header" data-layout="header">
          <div className="admin-section__heading" data-layout-part="title">
            <h1 id={titleId}>{heading ?? t(title)}</h1>
            {lead === undefined ? null : <p className="admin-section__lead">{t(lead)}</p>}
            {leadText === undefined ? null : <p className="admin-section__lead">{leadText}</p>}
          </div>
          {actions === undefined ? null : (
            <div className="admin-section__actions" data-layout="row" data-layout-part="actions">
              {actions}
            </div>
          )}
        </div>
      </div>
      {tabs}
      {children}
    </section>
  );
}

/** Loading text, or the error with a retry, for a list that is not there yet. */
export function LoadState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useI18n();
  if (error === null || error === undefined) {
    return (
      <p className="loading" role="status">
        {t("common.loading")}
      </p>
    );
  }
  return (
    <Notice
      tone="danger"
      icon={null}
      role="alert"
      actions={
        <Button variant="link" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      }
    >
      {errorText(t, error)}
    </Notice>
  );
}
