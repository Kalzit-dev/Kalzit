import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { isApiError } from "../../../api/client";
import { Input } from "../../../components/Field";
import { Form } from "../../../components/Form";
import { Select } from "../../../components/Select";
import { SettingCard, SettingRow } from "../../../components/SettingRow";
import { useI18n } from "../../../i18n/i18n";
import { followStored } from "../../../lib/keepTyped";
import { queued, useWaitingChanges } from "../../../lib/queuedChanges";
import { timeZones } from "../../../lib/timeSettings";
import { search } from "../../../shell/homeApi";
import { adminKeys, type Team, type TeamPatch, updateTeam } from "../api";
import type { useNotice } from "../components/Notice";
import { errorText } from "../errors";
import { TEAM_ERRORS } from "../errorTexts";

/** Dashboards offered as start dashboard, as on the account page. */
const START_CHOICES = 200;

/** The choice that stands for a start dashboard the caller may not open. */
const HIDDEN = "hidden";

type SettingField = "name" | "contactEmail" | "startDashboardId" | "timeZone";

/** The patch that puts back what `patch` changes. */
function undoPatch(patch: TeamPatch, team: Team): TeamPatch {
  const undo: TeamPatch = {};
  if (patch.name !== undefined) undo.name = team.name;
  if (patch.contactEmail !== undefined) undo.contactEmail = team.contactEmail ?? null;
  if (patch.timeZone !== undefined) undo.timeZone = team.timeZone ?? null;
  // A start dashboard the caller may not open is not named: undo leaves it alone rather than
  // clearing it.
  if (patch.startDashboardId !== undefined && team.startDashboardHidden !== true) {
    undo.startDashboardId = team.startDashboard?.id ?? null;
  }
  return undo;
}

/**
 * "Einstellungen" of a team (board Access084, frame 11; RG-42): its name, a contact address, and
 * the start dashboard and time zone for members who chose none themselves. Each change applies at
 * once and offers to undo it; a refused value shows at its field. Each setting is a row as on the
 * settings pages: its name and hint on the left, a control of the settings width on the right.
 */
export function TeamSettingsCard({
  orgId,
  team,
  notice,
  onChanged,
}: {
  orgId: string;
  team: Team;
  notice: ReturnType<typeof useNotice>;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [errors, setErrors] = useState<Partial<Record<SettingField, string>>>({});
  const dashboards = useQuery({
    queryKey: ["teamSettings", "dashboards", orgId],
    queryFn: ({ signal }) =>
      search(orgId, { q: "", kind: "dashboard", limit: START_CHOICES }, signal),
  });
  const queryClient = useQueryClient();
  const changesOf = ["team", orgId, team.id, "settings"];
  const change = useMutation({
    ...queued(...changesOf),
    mutationFn: async (input: { patch: TeamPatch; undo: boolean }) => {
      // Read when it is sent: a change before this one may have been refused.
      const stored = queryClient.getQueryData<Team>(adminKeys.team(orgId, team.id)) ?? team;
      await updateTeam(orgId, team.id, input.patch);
      return undoPatch(input.patch, stored);
    },
    onMutate: ({ patch }) => {
      setErrors((current) => {
        const next = { ...current };
        for (const key of Object.keys(patch) as SettingField[]) delete next[key];
        return next;
      });
    },
    onSuccess: async (back, { patch, undo }) => {
      await onChanged();
      const message = t(
        patch.name !== undefined ? "admin.teams.renamed" : "admin.teams.settings.saved",
        { name: patch.name ?? "" },
      );
      notice.show(
        undo || Object.keys(back).length === 0
          ? { message }
          : { message, undo: () => change.mutate({ patch: back, undo: true }) },
      );
    },
    onError: (error) => {
      const text = errorText(t, error, TEAM_ERRORS);
      const field = isApiError(error) ? error.field : undefined;
      if (
        field === "name" ||
        field === "contactEmail" ||
        field === "startDashboardId" ||
        field === "timeZone"
      ) {
        setErrors((current) => ({ ...current, [field]: text }));
      } else {
        notice.showError(text);
      }
    },
  });
  const apply = (patch: TeamPatch) => change.mutate({ patch, undo: false });
  // What is still being saved shows at once; the next change comes after it.
  const waiting: TeamPatch = Object.assign(
    {},
    ...useWaitingChanges<{ patch: TeamPatch }>(...changesOf).map((input) => input.patch),
  );

  const zones = timeZones();
  if (team.timeZone != null && !zones.includes(team.timeZone)) zones.unshift(team.timeZone);
  const start = team.startDashboard ?? null;
  const startChoices = (dashboards.data?.items ?? []).map((hit) => ({
    id: hit.id,
    label: [...hit.path, hit.title].join(" / "),
  }));
  if (start !== null && !startChoices.some((choice) => choice.id === start.id)) {
    startChoices.unshift({ id: start.id, label: start.title });
  }
  startChoices.sort((a, b) => a.label.localeCompare(b.label));

  return (
    <SettingCard title={t("admin.teams.settings.title")} titleAs="h3">
      <TextSetting
        label={t("admin.teams.name")}
        value={team.name}
        sent={waiting.name ?? team.name}
        error={errors.name}
        onCommit={(name) => apply({ name })}
      />
      <TextSetting
        label={t("admin.teams.settings.contactEmail")}
        type="email"
        value={team.contactEmail ?? ""}
        sent={(waiting.contactEmail === undefined ? team.contactEmail : waiting.contactEmail) ?? ""}
        error={errors.contactEmail}
        onCommit={(email) => apply({ contactEmail: email === "" ? null : email })}
      />
      <SettingRow
        label={t("admin.teams.settings.startDashboard")}
        help={t("admin.teams.settings.forMembers")}
        error={errors.startDashboardId}
        announceError={false}
        width="field"
      >
        <Select
          value={
            waiting.startDashboardId !== undefined
              ? (waiting.startDashboardId ?? "")
              : team.startDashboardHidden === true
                ? HIDDEN
                : (start?.id ?? "")
          }
          onChange={(value) => {
            if (value !== HIDDEN) {
              apply({ startDashboardId: value === "" ? null : value });
            }
          }}
        >
          <option value="">{t("admin.teams.settings.startDashboardNone")}</option>
          {team.startDashboardHidden === true ? (
            <option value={HIDDEN}>{t("admin.teams.settings.startDashboardHidden")}</option>
          ) : null}
          {startChoices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.label}
            </option>
          ))}
        </Select>
      </SettingRow>
      <SettingRow
        label={t("admin.teams.settings.timeZone")}
        help={t("admin.teams.settings.forMembers")}
        error={errors.timeZone}
        announceError={false}
        width="field"
      >
        <Select
          value={(waiting.timeZone === undefined ? team.timeZone : waiting.timeZone) ?? ""}
          onChange={(value) => apply({ timeZone: value === "" ? null : value })}
        >
          <option value="">{t("admin.teams.settings.timeZoneOrg")}</option>
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll("_", " ")}
            </option>
          ))}
        </Select>
      </SettingRow>
    </SettingCard>
  );
}

/** A text setting that applies when it is left or Enter is pressed, and only when it changed. */
function TextSetting({
  label,
  hint,
  type = "text",
  value,
  sent,
  error,
  onCommit,
}: {
  label: string;
  hint?: string;
  type?: "text" | "email";
  value: string;
  /** The value, or the one it gets with the save on its way. */
  sent: string;
  error: string | undefined;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  // A value changed elsewhere (undo, another tab) replaces the draft, never what is being typed.
  if (value !== shown) {
    setShown(value);
    setDraft(followStored(draft, shown, value));
  }
  const commit = () => {
    const next = draft.trim();
    if (next !== sent) onCommit(next);
  };
  return (
    <SettingRow label={label} help={hint} error={error} announceError={false} width="field">
      <Form onSubmit={commit}>
        <Input
          type={type}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
        />
      </Form>
    </SettingRow>
  );
}
