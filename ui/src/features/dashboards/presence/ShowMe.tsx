import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { meQuery } from "../../../api/auth";
import { request } from "../../../api/client";
import { SettingRow } from "../../../components/SettingRow";
import { Switch } from "../../../components/Switch";
import { useI18n } from "../../../i18n/i18n";
import { showToast } from "../../../lib/toasts";
import { errorMessage } from "../ui/errors";

const appRoute = getRouteApi("/_app");

/**
 * Whether the others see that the person has a dashboard open. One choice for every dashboard, so
 * the list of who is here and the account change the same one.
 */
export function ShowMeRow({ label, help }: { label: string; help: string }) {
  const { t } = useI18n();
  const { me } = appRoute.useRouteContext();
  const router = useRouter();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: ({ show }: { show: boolean; undo?: boolean }) =>
      request("PATCH", "/api/me", { showPresence: show }),
    onSuccess: async (_, { show, undo = false }) => {
      await queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
      await router.invalidate();
      const message = t(show ? "presence.shown" : "presence.notShown");
      showToast(
        undo ? { message } : { message, undo: () => save.mutate({ show: !show, undo: true }) },
      );
    },
  });
  const shown = save.isPending ? save.variables.show : (me.showPresence ?? true);
  return (
    <SettingRow
      label={label}
      help={help}
      error={save.isError ? errorMessage(t, save.error) : undefined}
    >
      <Switch checked={shown} onChange={(event) => save.mutate({ show: event.target.checked })} />
    </SettingRow>
  );
}
