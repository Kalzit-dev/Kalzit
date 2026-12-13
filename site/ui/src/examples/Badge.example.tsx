import { Badge } from "../../../../ui/src/components/Badge";
import { BADGE_TEXT, type BadgeKey } from "./Badge.spec";
import type { ExampleProps } from "./types";

/** The page Badge: a short word or count in its tone. */
export default function BadgeExample({ locale, values }: ExampleProps) {
  const tone = (values.tone ?? "neutral") as BadgeKey;
  return <Badge tone={tone}>{BADGE_TEXT[locale].words[tone]}</Badge>;
}
