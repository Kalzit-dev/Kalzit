import { FileValuesCard } from "../../../../ui/src/components/FileValuesCard";
import { FILE_VALUES_TEXT } from "./FileValuesCard.spec";
import type { ExampleProps } from "./types";

/** The page FileValuesCard: what only kalzit.toml or the environment sets. */
export default function FileValuesCardExample({ locale }: ExampleProps) {
  const text = FILE_VALUES_TEXT[locale];
  return (
    <FileValuesCard
      values={[
        {
          id: "address",
          label: text.address,
          help: text.addressHelp,
          value: "0.0.0.0:3000",
          mono: true,
          source: "server.http_addr",
          isDefault: true,
        },
        {
          id: "folder",
          label: text.folder,
          value: "/srv/kalzit",
          mono: true,
          source: "server.data_dir",
        },
        { id: "links", label: text.links, value: text.off, source: "KALZIT_SHARING_PUBLIC" },
      ]}
    />
  );
}
