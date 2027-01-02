import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { CertificateOffer } from "../../api/generated/shapes";
import { buttonClass } from "../../components/Button";
import { useRowContextMenu } from "../../components/ContextMenu";
import { ConfirmDialog } from "../../components/Dialog";
import { Icon } from "../../components/Icon";
import { PageActions } from "../../components/Page";
import type { ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { useI18n } from "../../i18n/i18n";
import { showToast } from "../../lib/toasts";
import { TrustCertificateDialog } from "../datasources/TrustCertificate";
import {
  ALERTING_KEY,
  type ContactPoint,
  contactPointsQuery,
  deleteContactPoint,
  rotateSecret,
  testContactPoint,
  updateContactPoint,
} from "./api";
import { ContactPointList } from "./ContactPointList";
import {
  deleteErrorText,
  SecretDialog,
  testErrorText,
  testText,
  trustInput,
  trustOffer,
} from "./contactParts";
import { alertingErrorText } from "./reasons";
import { AlertingLayout, useAlerting } from "./shared";

/**
 * "Alerting > Kontaktpunkte" (board Redesign089, frame 15): where notifications go. Organization
 * admins (`alerts:contacts`) add, test and delete them and renew a webhook's secret; a contact
 * point opens on its own page. Everyone else sees the list read-only with recipients as a count
 * and webhooks by host.
 */
export function ContactPointsPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { orgId, canContacts } = useAlerting();
  const points = useQuery({ ...contactPointsQuery(orgId), enabled: orgId !== "" });
  const [deleting, setDeleting] = useState<ContactPoint | null>(null);
  const [secret, setSecret] = useState<{ name: string; secret: string } | null>(null);
  // A Jira test opens a real issue: it asks first (D19).
  const [confirmTest, setConfirmTest] = useState<ContactPoint | null>(null);

  const remove = useMutation({
    mutationFn: (point: ContactPoint) => deleteContactPoint(orgId, point.id),
    onSuccess: async (_, point) => {
      setDeleting(null);
      showToast({ message: t("alerting.contact.deleted", { name: point.name }) });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
    },
  });
  // A secret lives only while its dialog shows: the answers that carried it are not kept.
  const rotate = useMutation({
    gcTime: 0,
    mutationFn: (point: ContactPoint) => rotateSecret(orgId, point.id),
    onSuccess: async (answer, point) => {
      setSecret({ name: point.name, secret: answer.secret });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId, "contact-points"] });
    },
    onError: (error) => showToast({ message: alertingErrorText(t, error), error: true }),
  });
  // A test that failed on the receiver's certificate offers to trust it (D12).
  const [trusting, setTrusting] = useState<{
    point: ContactPoint;
    offer: CertificateOffer;
  } | null>(null);
  const test = useMutation({
    mutationFn: (point: ContactPoint) => testContactPoint(orgId, point.id),
    onSuccess: (result, point) => {
      const offer = trustOffer(result, point.tlsSkipVerify === true, point.tlsPinSha256);
      showToast({
        message: testText(t, result, point.name),
        ...(result.ok ? {} : { error: true }),
        ...(offer === null
          ? {}
          : {
              action: {
                label: t("datasources.tlsTrust.offer"),
                run: () => setTrusting({ point, offer }),
              },
            }),
      });
    },
    onError: (error) => showToast({ message: testErrorText(t, error), error: true }),
  });
  const trust = useMutation({
    mutationFn: ({ point, offer }: { point: ContactPoint; offer: CertificateOffer }) =>
      updateContactPoint(orgId, point.id, trustInput(point, offer.sha256)),
    onSuccess: async (saved) => {
      setTrusting(null);
      showToast({ message: t("alerting.contact.trustSaved", { name: saved.name }) });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
    },
  });

  const list = points.data ?? [];
  /** A contact point's "…", and the same on a right click in its row (board ContextMenus086). */
  const entriesOf = (point: (typeof list)[number]): ToolbarMenuEntry[] => [
    {
      key: "edit",
      label: t("alerting.contact.menu.edit"),
      icon: "edit",
      onSelect: () =>
        void navigate({
          to: "/alerting/contact-points/$contactPointId",
          params: { contactPointId: point.id },
        }),
    },
    // "Testen" stands in the row itself (frame 15).
    ...(point.kind === "webhook"
      ? [
          {
            key: "rotate",
            label: t("alerting.contact.rotate"),
            icon: "refresh" as const,
            onSelect: () => rotate.mutate(point),
          },
        ]
      : []),
    { kind: "separator", key: "sep" },
    {
      key: "delete",
      label: t("alerting.contact.menu.delete"),
      icon: "trash",
      danger: true,
      onSelect: () => setDeleting(point),
    },
  ];
  const rowMenu = useRowContextMenu((id) => {
    const point = list.find((each) => each.id === id);
    return point === undefined || !canContacts
      ? null
      : { title: point.name, entries: entriesOf(point) };
  });
  const dialogs = (
    <>
      <ConfirmDialog
        open={confirmTest !== null}
        title={t("alerting.jira.testTitle", { name: confirmTest?.name ?? "" })}
        confirmLabel={t("alerting.jira.testConfirm")}
        busy={test.isPending}
        onConfirm={() => {
          if (confirmTest !== null) test.mutate(confirmTest);
          setConfirmTest(null);
        }}
        onCancel={() => setConfirmTest(null)}
      >
        {t("alerting.jira.testText")}
      </ConfirmDialog>
      <SecretDialog
        value={secret}
        onClose={() => {
          setSecret(null);
          rotate.reset();
        }}
      />
      {trusting === null ? null : (
        <TrustCertificateDialog
          offer={trusting.offer}
          busy={trust.isPending}
          error={trust.isError ? alertingErrorText(t, trust.error) : null}
          onConfirm={() => trust.mutate(trusting)}
          onClose={() => {
            setTrusting(null);
            trust.reset();
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={t("alerting.contact.deleteTitle", { name: deleting?.name ?? "" })}
        confirmLabel={t("alerting.contact.menu.delete")}
        busy={remove.isPending}
        error={remove.isError ? deleteErrorText(t, remove.error) : null}
        onConfirm={() => deleting !== null && remove.mutate(deleting)}
        onCancel={() => {
          setDeleting(null);
          remove.reset();
        }}
      >
        {t("alerting.contact.deleteText")}
      </ConfirmDialog>
    </>
  );

  // The rebuilt list (board Redesign089, frame 15); a contact point opens on its own page.
  return (
    <AlertingLayout
      tab="contactPoints"
      lead={t("alerting.contactPage.lead")}
      actions={
        canContacts ? (
          <PageActions>
            <Link
              to="/alerting/contact-points/new"
              search={{}}
              className={buttonClass({ variant: "primary" })}
            >
              <Icon name="plus" />
              {t("alerting.contact.newTitle")}
            </Link>
          </PageActions>
        ) : null
      }
    >
      <ContactPointList
        load={{
          pending: points.isPending,
          error: points.data === undefined ? points.error : null,
          retry: () => void points.refetch(),
        }}
        points={list}
        canContacts={canContacts}
        testing={test.isPending ? (test.variables?.id ?? null) : null}
        onTest={(point) => (point.kind === "jira" ? setConfirmTest(point) : test.mutate(point))}
        entries={entriesOf}
        rowMenu={rowMenu}
      />
      {dialogs}
    </AlertingLayout>
  );
}
