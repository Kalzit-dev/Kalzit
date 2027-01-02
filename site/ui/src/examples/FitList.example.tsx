import { FitList } from "../../../../ui/src/components/FitList";
import { Row } from "../../../../ui/src/components/List";
import { FIT_TEXT, ROOM } from "./FitList.spec";
import type { ExampleProps } from "./types";

/** The page FitList: as many rows as its place holds, and how many more there are. */
export default function FitListExample({ locale, values }: ExampleProps) {
  const text = FIT_TEXT[locale];
  return (
    <div style={{ blockSize: values.room === "large" ? ROOM.large : ROOM.medium }}>
      <FitList
        label={text.label}
        link={(look) => <a href="#favorites" {...look} />}
        linkLabel={text.all}
      >
        {text.rows.map((row) => (
          <Row key={row.name} title={row.name} detail={row.place} />
        ))}
      </FitList>
    </div>
  );
}
