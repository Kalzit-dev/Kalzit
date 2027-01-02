import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/Dialog";
import { Icon } from "../../components/Icon";
import { PageActions } from "../../components/Page";
import { useI18n } from "../../i18n/i18n";
import { showToast } from "../../lib/toasts";
import {
  ALERTING_KEY,
  expireSilence,
  type Matcher,
  previewSilence,
  type Rule,
  ruleQuery,
  type Silence,
  silencesQuery,
} from "./api";
import { alertingErrorText } from "./reasons";
import type { SilencesSearch } from "./routes";
import { labelPairs } from "./ruleModel";
import { SilenceDialogRedesign, SilenceGoneDialog, SilenceList } from "./SilenceList";
import { AlertingLayout, useAlerting } from "./shared";
import { type DialogStart, labelMatchers } from "./silenceModel";

/**
 * "Alerting > Stummschaltungen" (board frame 9): active and planned silences, or the expired
 * ones; ending one early; the dialog to add one, empty or from an instance.
 */
export function SilencesPage() {
  const { t } = useI18n();
  const search = useSearch({ from: "/_app/alerting/silences" }) as SilencesSearch;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgId, canWrite } = useAlerting();
  const expired = search.expired === true;
  const silences = useQuery({ ...silencesQuery(orgId), enabled: orgId !== "" });
  const fromRule = useQuery({
    ...ruleQuery(orgId, search.rule ?? ""),
    enabled: orgId !== "" && search.rule !== undefined,
  });
  const [again, setAgain] = useState<DialogStart | null>(null);
  const [ending, setEnding] = useState<Silence | null>(null);

  const end = useMutation({
    mutationFn: (silence: Silence) => expireSilence(orgId, silence.id),
    onSuccess: async () => {
      setEnding(null);
      showToast({ message: t("alerting.silences.ended") });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
    },
  });

  // The dialog opens from the address (a rule's menu, an instance, "Stummschaltung") or again
  // from an expired silence. What it starts with is worked out once: reading the rule again never
  // changes an open dialog.
  const address = canWrite ? addressOf(search) : null;
  const [opened, setOpened] = useState<{ address: string; start: DialogStart } | null>(null);
  if (opened !== null && opened.address !== address) {
    setOpened(null);
  } else if (opened === null && address !== null) {
    const start = startOf(
      search,
      fromRule.data,
      fromRule.isSuccess && fromRule.fetchStatus === "idle",
    );
    if (start !== null) setOpened({ address, start });
  }
  const start = again ?? (opened?.address === address ? opened.start : null);

  function closeDialog() {
    setAgain(null);
    if (search.rule !== undefined || search.label !== undefined || search.create === true) {
      void navigate({ to: "/alerting/silences", search: expired ? { expired: true } : {} });
    }
  }

  const all = silences.data ?? [];
  const shown = all.filter((silence) => (silence.status === "expired") === expired);
  const affected = useAffectedCounts(orgId, expired ? [] : shown, canWrite);
  const endDialog = (
    <ConfirmDialog
      open={ending !== null}
      title={t("alerting.silences.endTitle")}
      confirmLabel={t("alerting.silences.end")}
      busy={end.isPending}
      error={end.isError ? alertingErrorText(t, end.error) : null}
      onConfirm={() => ending !== null && end.mutate(ending)}
      onCancel={() => {
        setEnding(null);
        end.reset();
      }}
    >
      {t("alerting.silences.endText")}
    </ConfirmDialog>
  );

  // The rebuilt list and dialog (board Redesign089, frame 14, D15).
  return (
    <AlertingLayout
      tab="silences"
      lead={t("alerting.silences.leadRedesign")}
      actions={
        canWrite ? (
          <PageActions>
            <Button
              variant="primary"
              onClick={() => setAgain({ matchers: [{ label: "", op: "=", value: "" }] })}
            >
              <Icon name="bellOff" />
              {t("alerting.silences.add")}
            </Button>
          </PageActions>
        ) : null
      }
    >
      <SilenceList
        load={{
          pending: silences.isPending,
          error: silences.isError ? silences.error : null,
          retry: () => void silences.refetch(),
        }}
        expired={expired}
        shown={shown}
        canWrite={canWrite}
        affected={affected}
        onFilter={(next) =>
          void navigate({ to: "/alerting/silences", search: next ? { expired: true } : {} })
        }
        onAdd={() => setAgain({ matchers: [{ label: "", op: "=", value: "" }] })}
        onAgain={(silence) => setAgain({ matchers: silence.matchers })}
        onEnd={setEnding}
      />
      {start === null ? null : start.goneFrom !== undefined ? (
        <SilenceGoneDialog
          rule={start.goneFrom}
          hidden={start.hidden === true}
          onWholeRule={() =>
            address !== null && setOpened({ address, start: { matchers: start.matchers } })
          }
          onClose={closeDialog}
        />
      ) : (
        <SilenceDialogRedesign
          key={JSON.stringify(start)}
          orgId={orgId}
          start={start}
          onClose={closeDialog}
        />
      )}
      {endDialog}
    </AlertingLayout>
  );
}

/** What the address asks to silence, as one key; null when it asks for no dialog. */
function addressOf(search: SilencesSearch): string | null {
  if (search.rule !== undefined) return JSON.stringify([search.rule, search.fingerprint ?? null]);
  if (search.label !== undefined) return JSON.stringify(search.label);
  return search.create === true ? "create" : null;
}

/**
 * What the dialog starts with for an address; null while its rule is not read. An instance that is
 * not among the rule's is gone only once the rule was `read` afresh, and is never widened to the
 * whole rule without a word (`goneFrom`). Nor is one whose data the person may not see (`hidden`):
 * it may well exist, its labels are just not theirs to read.
 */
function startOf(
  search: SilencesSearch,
  rule: Rule | undefined,
  read: boolean,
): DialogStart | null {
  if (search.rule === undefined) {
    return {
      matchers:
        search.label === undefined
          ? [{ label: "", op: "=", value: "" }]
          : labelMatchers(search.label),
    };
  }
  if (rule === undefined) return null;
  const whole: Matcher = { label: "alertname", op: "=", value: rule.name };
  if (search.fingerprint === undefined) return { matchers: [whole] };
  const hidden = rule.dataHidden;
  const instance = hidden
    ? undefined
    : rule.instances?.find((item) => item.fingerprint === search.fingerprint);
  if (instance === undefined) {
    return read ? { matchers: [whole], goneFrom: rule.name, hidden } : null;
  }
  return {
    matchers: [
      whole,
      ...Object.entries(instance.labels).map(([label, value]) => ({
        label,
        op: "=" as const,
        value,
      })),
    ],
    from: labelPairs(instance.labels).join(", "),
  };
}

/**
 * How many instances each shown silence holds back now. The preview route needs `alerts:write`,
 * so only those who may write see the numbers; one query for the list, its previews one after
 * the other, so the page does not send a burst of requests.
 */
export function useAffectedCounts(
  orgId: string,
  silences: readonly Silence[],
  enabled: boolean,
): ReadonlyMap<string, number> {
  const current = silences.filter((silence) => silence.status !== "expired");
  const counts = useQuery({
    queryKey: [ALERTING_KEY, orgId, "silence-counts", current.map((silence) => silence.id)],
    queryFn: async ({ signal }) => {
      const out = new Map<string, number>();
      for (const silence of current) {
        out.set(silence.id, (await previewSilence(orgId, silence.matchers, signal)).length);
      }
      return out;
    },
    enabled: enabled && orgId !== "" && current.length > 0,
    staleTime: 30_000,
  });
  return counts.data ?? NO_COUNTS;
}

const NO_COUNTS: ReadonlyMap<string, number> = new Map();
