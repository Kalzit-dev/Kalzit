import { Button } from "../../../../ui/src/components/Button";
import { Icon } from "../../../../ui/src/components/Icon";
import { List, Row } from "../../../../ui/src/components/List";
import { LIST_TEXT } from "./List.spec";
import type { ExampleProps } from "./types";

/** The page List: data sources as rows, each with its kind, a count and an action. */
export default function ListExample({ locale, values }: ExampleProps) {
  const text = LIST_TEXT[locale];
  const density = values.density === "comfortable" ? "comfortable" : "compact";
  return (
    <List label={text.label}>
      {text.rows.map((row) => (
        <Row
          key={row.title}
          title={row.title}
          meta={row.meta}
          detail={row.detail}
          leading={<Icon name="dataSources" />}
          density={density}
          actions={<Button size="small">{text.edit}</Button>}
        />
      ))}
    </List>
  );
}
