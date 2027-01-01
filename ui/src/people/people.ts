import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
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

/** What is known of a person: nothing while it loads, and for an id left out (`undefined`). */
export function usePerson(id: string | undefined): Person | undefined {
  return useQuery({ ...personQuery(id ?? ""), enabled: id !== undefined && id !== "" }).data;
}

/** Which of these people show a picture, for what can only be done to one. */
export function useWithPicture(ids: readonly string[], on: boolean): ReadonlySet<string> {
  return useQueries({
    queries: on ? ids.map((id) => personQuery(id)) : [],
    combine: withPicture,
  });
}

function withPicture(results: readonly { data: Person | undefined }[]): ReadonlySet<string> {
  return new Set(
    results.flatMap(({ data }) =>
      data === undefined || data.picture === null ? [] : [data.userId],
    ),
  );
}
