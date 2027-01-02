import {
  type QueryClient,
  QueryObserver,
  queryOptions,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";
import { fetchPeople, MAX_PEOPLE, type Person } from "./api";

/**
 * What is known of people by their id, for their pictures and tasks. Each person is a cache entry
 * of their own, and everyone asked about in one go travels in one request: a list of fifty
 * members sends one, not fifty.
 */
export const PEOPLE_KEY = "people";

interface Waiting {
  id: string;
  resolve: (person: Person) => void;
  reject: (error: unknown) => void;
}

let waiting: Waiting[] = [];

async function send(asked: readonly Waiting[]): Promise<void> {
  const ids = [...new Set(asked.map(({ id }) => id))];
  try {
    const found = new Map((await fetchPeople(ids)).map((person) => [person.userId, person]));
    for (const { id, resolve } of asked) {
      // Left out of the answer: nothing one may know of them, so their initials.
      resolve(found.get(id) ?? { userId: id, job: "", picture: null });
    }
  } catch (error) {
    for (const { reject } of asked) {
      reject(error);
    }
  }
}

function askAbout(id: string): Promise<Person> {
  return new Promise((resolve, reject) => {
    waiting.push({ id, resolve, reject });
    if (waiting.length > 1) {
      return;
    }
    // After the avatars drawn together have all asked.
    setTimeout(() => {
      const asked = waiting;
      waiting = [];
      for (let start = 0; start < asked.length; start += MAX_PEOPLE) {
        void send(asked.slice(start, start + MAX_PEOPLE));
      }
    });
  });
}

export function personQuery(id: string) {
  return queryOptions({
    queryKey: [PEOPLE_KEY, id],
    queryFn: () => askAbout(id),
    // A picture changes rarely; who changes their own sees it at once (`OwnPictureCard`).
    staleTime: 5 * 60_000,
    // Without an answer the initials stand; nothing to try again or to report.
    retry: false,
  });
}

interface Watch {
  tell: Set<() => void>;
  /** Asks again when what is known is no longer fresh, as a first avatar would. */
  refresh: () => void;
  stop: () => void;
}

/** One subscription per person, however many avatars show them: a list may hold one in each row. */
const watched = new WeakMap<QueryClient, Map<string, Watch>>();

function watchPerson(client: QueryClient, id: string, changed: () => void): () => void {
  const people = watched.get(client) ?? new Map<string, Watch>();
  watched.set(client, people);
  let watch = people.get(id);
  if (watch === undefined) {
    const tell = new Set<() => void>();
    const observer = new QueryObserver(client, {
      ...personQuery(id),
      notifyOnChangeProps: ["data"],
    });
    const stop = observer.subscribe(() => {
      for (const one of tell) {
        one();
      }
    });
    const refresh = () => {
      const { isStale, fetchStatus } = observer.getCurrentResult();
      if (isStale && fetchStatus === "idle") {
        void observer.refetch({ cancelRefetch: false });
      }
    };
    watch = { tell, refresh, stop };
    people.set(id, watch);
  } else {
    watch.refresh();
  }
  const { tell, stop } = watch;
  tell.add(changed);
  return () => {
    tell.delete(changed);
    if (tell.size === 0) {
      people.delete(id);
      stop();
    }
  };
}

/** What is known of a person: nothing while it loads, and for an id left out (`undefined`). */
export function usePerson(id: string | undefined): Person | undefined {
  const client = useQueryClient();
  const subscribe = useCallback(
    (changed: () => void) =>
      id === undefined || id === "" ? () => undefined : watchPerson(client, id, changed),
    [client, id],
  );
  return useSyncExternalStore(subscribe, () =>
    id === undefined || id === ""
      ? undefined
      : client.getQueryData<Person>(personQuery(id).queryKey),
  );
}
