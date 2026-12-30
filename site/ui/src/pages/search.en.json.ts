import { searchIndex } from "../data/search";

/** The English search index, written at build time (board UiSite, frame 9). */
export function GET(): Response {
  return new Response(JSON.stringify(searchIndex("en")), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
