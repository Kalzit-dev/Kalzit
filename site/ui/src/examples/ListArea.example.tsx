import { List, Row } from "../../../../ui/src/components/List";
import { ListArea } from "../../../../ui/src/components/ListArea";
import { LIST_AREA_TEXT } from "./ListArea.spec";
import type { ExampleProps } from "./types";

/** The page ListArea: rows whose facts stand in columns where the list is wide enough. */
export default function ListAreaExample({ locale }: ExampleProps) {
  const text = LIST_AREA_TEXT[locale];
  return (
    <ListArea>
      <List columns label={text.label}>
        {text.rows.map((row) => (
          <Row key={row.name} title={row.name} facts={row.facts} />
        ))}
      </List>
    </ListArea>
  );
}
