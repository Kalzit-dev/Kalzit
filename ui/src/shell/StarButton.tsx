import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import { useI18n } from "../i18n/i18n";
import { showErrorToast } from "../lib/toasts";
import { HOME_KEY, recordView, setStarred, starredQuery } from "./homeApi";
import { apiErrorText } from "./shellErrors";
import "./shellUx.css";

/** Whether a dashboard is starred, and a toggle that stars it or takes the star off. */
export interface DashboardStar {
  starred: boolean;
  toggle: () => void;
}

/** The dashboard's star; `undefined` until it is loaded. */
export function useDashboardStar(orgId: string, dashboardId: string): DashboardStar | undefined {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const starred = useQuery(starredQuery(orgId, dashboardId));
  const change = useMutation({
    mutationFn: (next: boolean) => setStarred(orgId, dashboardId, next),
    onMutate: (next) => {
      queryClient.setQueryData(starredQuery(orgId, dashboardId).queryKey, next);
    },
    onError: (error, next) => {
      queryClient.setQueryData(starredQuery(orgId, dashboardId).queryKey, !next);
      showErrorToast(apiErrorText(t, error));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [HOME_KEY, orgId, "stars"] }),
  });
  const on = starred.data;
  return on === undefined ? undefined : { starred: on, toggle: () => change.mutate(!on) };
}

/**
 * Stars or unstars a dashboard for the start page. A toggle button: `aria-pressed` says whether
 * it is starred, the filled icon and weight show it, never an accent frame. Its name stays the
 * same in both states (as on the start page's cards): a screen reader hears "Favorite, pressed",
 * not a name that changes along with the state.
 */
export function StarButton({
  orgId,
  dashboardId,
  compact = false,
}: {
  orgId: string;
  dashboardId: string;
  /** Only the star, quiet, with its name in a tooltip: the dashboard header. */
  compact?: boolean;
}) {
  const { t } = useI18n();
  // Starred here, by a click: only then does the star fill with its motion, never on load.
  const [clicked, setClicked] = useState(false);
  const star = useDashboardStar(orgId, dashboardId);
  if (star === undefined) {
    return null;
  }
  const { starred: on, toggle } = star;
  const play = clicked && on;
  function click() {
    setClicked(true);
    toggle();
  }
  if (compact) {
    return (
      <IconButton
        icon={on ? "starFilled" : "star"}
        label={t("shell.start.starToggle")}
        tipAlign="start"
        className="star-button"
        aria-pressed={on}
        playIcon={play}
        onClick={click}
      />
    );
  }
  return (
    <Button
      className="star-button"
      icon={on ? "starFilled" : "star"}
      playIcon={play}
      aria-pressed={on}
      onClick={click}
    >
      {t("shell.start.starToggle")}
    </Button>
  );
}

/** Records that the dashboard was opened, once per dashboard page, for the start page. */
export function useRecordView(orgId: string, dashboardId: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    recordView(orgId, dashboardId).then(
      () => queryClient.invalidateQueries({ queryKey: [HOME_KEY, orgId, "recents"] }),
      // A view that was not recorded only misses from the start page; nothing to tell.
      () => undefined,
    );
  }, [orgId, dashboardId, queryClient]);
}
