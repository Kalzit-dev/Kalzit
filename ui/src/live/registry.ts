import type { LiveClient } from "./client";

/**
 * The tab's live connections by organization (`liveClient`). Its own small module: signing out
 * closes them without loading the connection itself into the first page load.
 */
export const clients = new Map<string, LiveClient>();

/** Closes every live connection of the tab and forgets them (signing out). */
export function resetLiveClients(): void {
  for (const client of clients.values()) {
    client.dispose();
  }
  clients.clear();
}
