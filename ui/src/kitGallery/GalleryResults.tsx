import { useState } from "react";
import { ResultFrame } from "../components/ResultFrame";
import { SourceMark } from "../components/SourceMark";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "../components/Table";
import { KIND_FAMILIES } from "../lib/sourceKinds";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * Results and where they come from (board Ask091, K3 and K9): the frame around a result in each
 * state and the mark of every shipped source type. A group of its own, so the pictures of the
 * other groups stay as they are.
 */

const none = () => undefined;

/** A small table, as an answer shows it. */
function Racks({ label }: { label: string }) {
  const g = useGalleryText();
  return (
    <TableScroll title={label}>
      <Table>
        <TableHead>
          <TableRow>
            <TableHeader>{g("kitGallery.hall")}</TableHeader>
            <TableHeader>{g("kitGallery.rack")}</TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell>{g("kitGallery.hallB")}</TableCell>
            <TableCell>B2-06</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>{g("kitGallery.hallA")}</TableCell>
            <TableCell>A2-06</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </TableScroll>
  );
}

export function Results() {
  const g = useGalleryText();
  const [view, setView] = useState<"series" | "table">("series");
  const label = (state: string) => `${g("kitGallery.result")}: ${state}`;
  return (
    <Group id="kit-results" title={g("kitGallery.results")}>
      <Case name="ResultFrame: a table without a head, with a note">
        <div className="kit-gallery__fill">
          <ResultFrame label={label(g("kitGallery.twoRows"))} note={g("kitGallery.rowsWereCut")}>
            <Racks label={g("kitGallery.racks")} />
          </ResultFrame>
        </div>
      </Case>
      <Case name="ResultFrame: chart, with a legend, views and a button to enlarge">
        <div className="kit-gallery__fill">
          <ResultFrame
            label={label(g("kitGallery.timeSeries"))}
            legend={
              <>
                <span>{g("kitGallery.hallB")}</span>
                <span>{g("kitGallery.hallA")}</span>
              </>
            }
            views={[
              { id: "series", label: g("kitGallery.timeSeries") },
              { id: "table", label: g("kitGallery.asTable") },
            ]}
            view={view}
            onView={setView}
            onEnlarge={none}
            height="chart"
          >
            {view === "table" ? <Racks label={g("kitGallery.racksOfTheChart")} /> : null}
          </ResultFrame>
        </div>
      </Case>
      <Case name="ResultFrame: loading as a table and as a canvas">
        <div className="kit-gallery__fill">
          <ResultFrame label={label(g("kitGallery.tableLoads"))} state="loading" />
          <ResultFrame label={label(g("kitGallery.graphLoads"))} state="loading" height="canvas" />
        </div>
      </Case>
      <Case name="ResultFrame: empty, error, withheld">
        <div className="kit-gallery__fill">
          <ResultFrame label={label(g("kitGallery.noRows"))} state="empty" />
          <ResultFrame
            label={label(g("kitGallery.resultFailed"))}
            state="error"
            message={g("kitGallery.theQueryTookTooLong")}
          />
          <ResultFrame label={label(g("kitGallery.withheld"))} state="withheld" />
        </div>
      </Case>
      <Case name="ResultFrame: a pane beside the text">
        <div className="kit-gallery__fill kit-gallery__split">
          <ResultFrame
            label={label(g("kitGallery.besideTheText"))}
            variant="pane"
            onEnlarge={none}
            legend={<span>{g("kitGallery.racks")}</span>}
          >
            <Racks label={g("kitGallery.racksOfThePane")} />
          </ResultFrame>
        </div>
      </Case>
      <Case name="SourceMark: every shipped type, medium">
        {Object.keys(KIND_FAMILIES).map((type) => (
          <SourceMark key={type} type={type} label={type} />
        ))}
      </Case>
      <Case name="SourceMark: small; a plugin with and without its name; an unknown type">
        {Object.keys(KIND_FAMILIES).map((type) => (
          <SourceMark key={type} type={type} size="small" />
        ))}
        <SourceMark type="com.example.hana" size="small" label={g("kitGallery.sapHana")} />
        <SourceMark type="com.example.hana" name={g("kitGallery.sapHana")} />
        <SourceMark type="com.example.hana" />
        <SourceMark type="unknown" />
      </Case>
    </Group>
  );
}
