import { searchIndex } from "../data/search";

/** The German search index, written at build time (board UiSite, frame 9). */
export function GET(): Response {
  return new Response(JSON.stringify(searchIndex("de")), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
