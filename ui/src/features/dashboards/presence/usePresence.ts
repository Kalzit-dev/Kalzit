import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import { ORG_QUERY_KEY } from "../../../api/orgs";
import { liveClient } from "../../../live/client";
import { useTogether } from "../../../org/useTogether";
import { isPhone } from "../../../styles/breakpoints";
import type { Activity, PresenceSession } from "./session";

/**
 * Joins a dashboard while its page is open and presence is on; without it, nothing of it is
 * loaded. The session it answers stays the same while people come and go: only what follows it
 * (PresenceBar.tsx) is drawn again, never the page. A wall display (kiosk, TV mode) is no person
 * and does not join.
 */
export function usePresence(
  orgId: string,
  dashboardId: string,
  meId: string,
  wall: boolean,
  /** When the dashboard was last read: a join the server ended is tried again then. */
  readAt: number,
): PresenceSession | null {
  const on = useTogether().presence && !wall;
  const queryClient = useQueryClient();
  const [session, setSession] = useState<PresenceSession | null>(null);
  // Switched off while the page is open: the organization says so from now on, and the settings
  // and the next dashboard follow.
  const onOff = useEffectEvent(() => {
    void queryClient.invalidateQueries({ queryKey: [ORG_QUERY_KEY, orgId] });
  });
  useEffect(() => {
    if (!on) {
      return;
    }
    let wanted = true;
    let joined: PresenceSession | undefined;
    import("./session").then(
      ({ PresenceSession }) => {
        if (wanted) {
          joined = new PresenceSession(liveClient(orgId), dashboardId, meId, isPhone(), () =>
            onOff(),
          );
          joined.start();
          setSession(joined);
        }
      },
      // Its code did not arrive (no network): the dashboard works as it does without presence.
      () => undefined,
    );
    return () => {
      wanted = false;
      joined?.end();
      setSession(null);
    };
  }, [on, orgId, dashboardId, meId]);
  useEffect(() => {
    if (readAt > 0) {
      session?.tryAgain();
    }
  }, [session, readAt]);
  return session;
}

/** Says what the person does on the dashboard, whenever it changes. */
export function useDoing(session: PresenceSession | null, { state, panelId }: Activity): void {
  useEffect(() => {
    session?.doing({ state, panelId });
  }, [session, state, panelId]);
}
