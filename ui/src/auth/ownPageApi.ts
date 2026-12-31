import { queryOptions } from "@tanstack/react-query";
import { expectShape, isRecord, request } from "../api/client";
import type { Language } from "../i18n/i18n";

/** An own text page of the server (imprint, privacy), in one language (docs/api/sign-in-page.md). */
export interface OwnTextPage {
  slug: string;
  title: string;
  /** Markdown marks, never HTML. */
  text: string;
}

function isOwnPage(value: unknown): value is OwnTextPage {
  return (
    isRecord(value) &&
    typeof value.slug === "string" &&
    typeof value.title === "string" &&
    typeof value.text === "string"
  );
}

export function ownPageIn(slug: string, language: Language) {
  return queryOptions({
    queryKey: ["ownPage", slug, language],
    queryFn: async () =>
      expectShape(
        await request(
          "GET",
          `/api/pages/${encodeURIComponent(slug)}?lang=${language}`,
          undefined,
          { sessionless: true },
        ),
        isOwnPage,
        "page",
      ),
    staleTime: 60_000,
  });
}
