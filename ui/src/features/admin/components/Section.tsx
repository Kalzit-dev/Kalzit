import { type ReactNode, useId, useState } from "react";
import { Button } from "../../../components/Button";
import { EmptyState } from "../../../components/EmptyState";
import { Notice } from "../../../components/Notice";
import { PageHeader } from "../../../components/PageHeader";
import { type MessageKey, useI18n } from "../../../i18n/i18n";
import { useDocumentTitle } from "../../../lib/useDocumentTitle";
import { usePublishCrumbTitle } from "../../../shell/crumbTitle";
import { SectionActionsSlot } from "../../settings/SectionActions";
import { errorText } from "../errors";
import { useEmbeddedSection } from "../sections";
import "../admin.css";

/**
 * One administration section, a page of its own under the kit's `PageHeader`: its heading (the
 * page's h1), a lead line, actions on the right, then the content. What only the content knows
 * how to do comes into the header through `SectionActions`.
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
  /** A `HandbookLink` at the end of the lead. */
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
  const [slot, setSlot] = useState<HTMLElement | null>(null);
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
            {/* The header around it is the detail page's: the content's actions stay here. */}
            <SectionActionsSlot value={undefined}>{children}</SectionActionsSlot>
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
        <PageHeader title={heading ?? t(title)} titleId={titleId} />
        {allowed === false ? (
          <EmptyState icon="lock" title={t("admin.forbidden.title")}>
            {t("admin.forbidden.section")}
          </EmptyState>
        ) : null}
      </section>
    );
  }
  return (
    <section className="admin-section" aria-labelledby={titleId}>
      <PageHeader
        title={heading ?? t(title)}
        titleId={titleId}
        lead={leadText ?? (lead === undefined ? undefined : t(lead))}
        help={help}
        back={back}
        action={actions}
        actionsRef={setSlot}
      />
      <SectionActionsSlot value={slot}>
        {tabs}
        {children}
      </SectionActionsSlot>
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
