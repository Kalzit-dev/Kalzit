import { Button } from "../components/Button";
import { CodeBlock } from "../components/CodeBlock";
import { Prose } from "../components/Prose";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * Text to read (board Ask091, K2 and K6): an answer in words and code. A group of its own, so the
 * pictures of the other groups stay as they are.
 */

const QUERY = "SELECT hall, rack, max(inlet_c) FROM rack_metrics GROUP BY hall, rack";
const LONG = [
  "SELECT",
  "  hall,",
  "  rack,",
  '  round(max(inlet_c), 1) AS "Max. inlet °C",',
  '  round(avg(inlet_c), 1) AS "Average inlet °C"',
  "FROM rack_metrics",
  "WHERE time > now() - interval '24 hours'",
  "GROUP BY hall, rack",
  "ORDER BY 3 DESC",
  "LIMIT 5",
].join("\n");

export function Texts() {
  const g = useGalleryText();
  return (
    <Group id="kit-prose" title={g("kitGallery.textToRead")}>
      <Case name="Prose: finished, from Markdown">
        <Prose text={g("kitGallery.answerInWords")} />
      </Case>
      <Case name="Prose: markup and links that leave stay text">
        <Prose text={g("kitGallery.unsafeAnswer")} />
      </Case>
      <Case name="Prose: what people write, with a mention, a line break and a link">
        <Prose text={g("kitGallery.comment")} mention={() => "Jonas Brandt"} />
      </Case>
      <Case name="Prose: running, and before the first word">
        <div className="kit-gallery__fill">
          <Prose text={g("kitGallery.halfAnswer")} streaming />
          <Prose text="" streaming />
        </div>
      </Case>
      <Case name="Prose: muted, own elements">
        <Prose muted>
          <p>{g("kitGallery.quietWords")}</p>
        </Prose>
      </Case>
      <Case name="CodeBlock: short, with a language, a caption and Copy">
        <div className="kit-gallery__fill">
          <CodeBlock
            code={QUERY}
            language="SQL"
            caption={g("kitGallery.queryOfTheAnswer")}
            copyLabel={g("kitGallery.copyTheQuery")}
            actions={
              <Button variant="ghost" size="small">
                {g("kitGallery.editTheQuery")}
              </Button>
            }
          />
        </div>
      </Case>
      <Case name="CodeBlock: long, cut off with a button for the rest">
        <div className="kit-gallery__fill">
          <CodeBlock
            code={LONG}
            caption={g("kitGallery.longQuery")}
            maxLines={4}
            moreLabel={g("kitGallery.showWholeQuery")}
          />
        </div>
      </Case>
      <Case name="CodeBlock: wrapped, scrolling sideways, without a head">
        <div className="kit-gallery__narrow">
          <CodeBlock code={QUERY} caption={g("kitGallery.wrapped")} />
        </div>
        <div className="kit-gallery__narrow">
          <CodeBlock code={QUERY} caption={g("kitGallery.sideways")} wrap={false} />
        </div>
        <CodeBlock code="kalzit db copy" />
      </Case>
    </Group>
  );
}
