import { Link } from "@tanstack/react-router";
import { ListStep } from "../../components/ListArea";
import { Button } from "../../components/Button";
import { ContextMenu, type useRowContextMenu } from "../../components/ContextMenu";
import { EmptyState } from "../../components/EmptyState";
import { Hint } from "../../components/Hint";
import { Notice } from "../../components/Notice";
import { Skeleton } from "../../components/Skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "../../components/Table";
import { Tag } from "../../components/Tag";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import type { ContactPoint } from "./api";
import { usedByText } from "./contactParts";
import { contactSummary } from "./RuleEditorPage";
import { alertingErrorText, deliveryResultText } from "./reasons";
import { useAlertTime } from "./shared";
import "./contactList.css";

export interface ContactPointListProps {
  /** The state of the list's request. */
  load: { pending: boolean; error: unknown; retry: () => void };
  points: readonly ContactPoint[];
  canContacts: boolean;
  testing: string | null;
  onTest: (point: ContactPoint) => void;
  entries: (point: ContactPoint) => ToolbarMenuEntry[];
  rowMenu: ReturnType<typeof useRowContextMenu>;
}

/**
 * The contact points with the alerting switch on (board Redesign089, frame 15 and the states of
 * frame 17): the name with kind and target in one cell, the last delivery as a word with its
 * time (a failed one with its reason and how many it affects), and who uses it. Recipients only
 * as a count, webhooks only by host. "Testen" in the row, the rest in its menu; the name opens
 * the contact point's own page. The page (ContactPointsPage) keeps the data and the dialogs.
 */
export function ContactPointList(props: ContactPointListProps) {
  const { t } = useI18n();
  const { load, points, canContacts } = props;
  if (load.error !== null && load.error !== undefined) {
    return (
      <EmptyState
        icon="alert"
        title={t("alerting.contactPage.listFailed")}
        action={{ label: t("common.retry"), onClick: load.retry }}
      >
        {`${alertingErrorText(t, load.error)} ${t("alerting.list.keepChecking")}`}
      </EmptyState>
    );
  }
  return (
    <div className="contact-list">
      {canContacts ? null : <Notice role="status">{t("alerting.contactPage.readOnly")}</Notice>}
      {load.pending ? (
        <div className="contact-list__loading" aria-busy="true">
          <Skeleton lines={3} />
        </div>
      ) : points.length === 0 ? (
        <EmptyState
          icon="bell"
          title={t("alerting.contact.empty")}
          action={
            canContacts
              ? {
                  label: t("alerting.contact.newTitle"),
                  look: "secondary",
                  link: (look) => <Link to="/alerting/contact-points/new" search={{}} {...look} />,
                }
              : undefined
          }
        >
          {t("alerting.contactPage.emptyText")}
        </EmptyState>
      ) : (
        <TableScroll title={t("alerting.tab.contactPoints")}>
          <ContextMenu {...props.rowMenu.props} />
          <Table stack shared {...props.rowMenu.trigger}>
            <TableHead>
              <TableRow>
                <TableHeader share="name">{t("alerting.contact.column.name")}</TableHeader>
                <TableHeader step={2}>{t("alerting.contact.column.kind")}</TableHeader>
                <TableHeader step={2}>{t("alerting.contactPage.target")}</TableHeader>
                {/* The last delivery is answered with `alerts:contacts` only. */}
                {canContacts ? (
                  <TableHeader>{t("alerting.contact.column.delivery")}</TableHeader>
                ) : null}
                <TableHeader>{t("alerting.contactPage.usedBy")}</TableHeader>
                <TableHeader step={3}>{t("alerting.list.col.changed")}</TableHeader>
                {canContacts ? (
                  <TableHeader actions>
                    <span className="visually-hidden">{t("alerting.rules.column.actions")}</span>
                  </TableHeader>
                ) : null}
              </TableRow>
            </TableHead>
            <TableBody>
              {points.map((point) => (
                <ContactRow key={point.id} point={point} {...props} />
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      )}
      <Hint>{t(canContacts ? "alerting.contact.footerAdmin" : "alerting.contact.footer")}</Hint>
    </div>
  );
}

function ContactRow({ point, ...props }: ContactPointListProps & { point: ContactPoint }) {
  const { t } = useI18n();
  const time = useAlertTime();
  const delivery = point.lastDelivery;
  return (
    <TableRow {...props.rowMenu.row(point.id)}>
      <TableCell>
        <span className="contact-list__lines">
          <span className="contact-list__title">
            {/* In a span of its own, so the link stays a link in text (WCAG 2.5.8). */}
            <span>
              <Link
                to="/alerting/contact-points/$contactPointId"
                params={{ contactPointId: point.id }}
              >
                {point.name}
              </Link>
            </span>
            {point.tlsSkipVerify === true ? (
              <Tag title={t("alerting.contact.tlsSkipBadgeTitle")}>
                {t("alerting.contact.tlsSkipBadge")}
              </Tag>
            ) : null}
          </span>
          <ListStep until={2}>
            <span className="contact-list__sub">
              {`${t(`alerting.contact.kind.${point.kind}`)} · ${contactSummary(t, point)}`}
            </span>
          </ListStep>
        </span>
      </TableCell>
      <TableCell step={2}>{t(`alerting.contact.kind.${point.kind}`)}</TableCell>
      <TableCell step={2}>{contactSummary(t, point)}</TableCell>
      {props.canContacts ? (
        <TableCell label={t("alerting.contact.column.delivery")}>
          {delivery === null ? (
            <span className="contact-list__sub">{t("alerting.contact.never")}</span>
          ) : delivery.ok ? (
            t("alerting.contactPage.delivered", { at: time(delivery.at) })
          ) : (
            <span className="contact-list__lines">
              <span className="contact-list__failed">
                {t("alerting.contactPage.failedAt", { at: time(delivery.at) })}
              </span>
              <span className="contact-list__sub">
                {t("alerting.contactPage.failedWhy", {
                  error: deliveryResultText(t, delivery.error ?? "failed"),
                  used: usedByText(t, point),
                })}
              </span>
            </span>
          )}
        </TableCell>
      ) : null}
      <TableCell label={t("alerting.contactPage.usedBy")}>{usedByText(t, point)}</TableCell>
      <TableCell step={3}>{time(point.updatedAt)}</TableCell>
      {props.canContacts ? (
        <TableCell actions>
          {/* "Testen" and the row menu side by side, at the cell's end. */}
          <div className="contact-list__actions">
            <Button
              size="small"
              loading={props.testing === point.id}
              aria-label={t("alerting.contactPage.runTestNamed", { name: point.name })}
              onClick={() => props.onTest(point)}
            >
              {t("alerting.contactPage.runTest")}
            </Button>
            <ToolbarMenu
              label={t("alerting.contact.menu.label", { name: point.name })}
              icon="more"
              entries={props.entries(point)}
            />
          </div>
        </TableCell>
      ) : null}
    </TableRow>
  );
}
