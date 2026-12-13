import { Button } from "../../../../ui/src/components/Button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../ui/src/components/Table";
import { TABLE_TEXT } from "./Table.spec";
import type { ExampleProps } from "./types";

/** The page Table: a short list of data sources with a column of row actions. */
export default function TableExample({ locale, values }: ExampleProps) {
  const text = TABLE_TEXT[locale];
  return (
    <Table stack={values.stack === "on"} compact={values.compact === "on"}>
      <TableHead>
        <TableRow>
          <TableHeader>{text.name}</TableHeader>
          <TableHeader>{text.kind}</TableHeader>
          <TableHeader>{text.status}</TableHeader>
          <TableHeader actions>
            <span className="visually-hidden">{text.actions}</span>
          </TableHeader>
        </TableRow>
      </TableHead>
      <TableBody>
        {text.rows.map((row) => (
          <TableRow key={row.name}>
            <TableCell>{row.name}</TableCell>
            <TableCell label={text.kind} muted>
              {row.kind}
            </TableCell>
            <TableCell label={text.status}>{row.status}</TableCell>
            <TableCell actions>
              <Button variant="ghost" size="small" aria-label={`${text.edit}: ${row.name}`}>
                {text.edit}
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
