import { useState } from "react";
import { ResultFrame, type ResultState } from "../../../../ui/src/components/ResultFrame";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../ui/src/components/Table";
import { RESULT_TEXT } from "./ResultFrame.spec";
import type { ExampleProps } from "./types";

const ROWS = [
  ["checkout", 214],
  ["payment", 38],
  ["stock", 5],
] as const;

/** The page ResultFrame: a small result in the text, as a table or a list. */
export default function ResultFrameExample({ locale, values }: ExampleProps) {
  const text = RESULT_TEXT[locale];
  const [view, setView] = useState<"table" | "list">("table");
  return (
    <ResultFrame
      label={text.label}
      state={(values.state ?? "ready") as ResultState}
      views={[
        { id: "table", label: text.table },
        { id: "list", label: text.list },
      ]}
      view={view}
      onView={setView}
      onEnlarge={() => undefined}
      note={text.note}
    >
      {view === "table" ? (
        <Table compact>
          <TableHead>
            <TableRow>
              <TableHeader>{text.service}</TableHeader>
              <TableHeader>{text.errors}</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {ROWS.map(([service, errors]) => (
              <TableRow key={service}>
                <TableCell>{service}</TableCell>
                <TableCell>{errors}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <ul>
          {ROWS.map(([service, errors]) => (
            <li key={service}>{`${service}: ${errors}`}</li>
          ))}
        </ul>
      )}
    </ResultFrame>
  );
}
