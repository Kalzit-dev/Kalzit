import { useState } from "react";
import { PagedSelect } from "../../../../ui/src/components/PagedSelect";
import { PAGED_TEXT } from "./PagedSelect.spec";
import type { ExampleProps } from "./types";

const none = () => undefined;

/** The page PagedSelect: people in pages; “Show more” adds the second page. */
export default function PagedSelectExample({ locale, values }: ExampleProps) {
  const text = PAGED_TEXT[locale];
  const [owner, setOwner] = useState("");
  const [all, setAll] = useState(false);
  const loaded = values.state !== "loading" && values.state !== "error";
  const names = all ? [...text.first, ...text.next] : text.first;
  return (
    <PagedSelect
      label={text.label}
      value={owner}
      onChange={setOwner}
      options={loaded ? names.map((name) => ({ id: name, label: name })) : undefined}
      anyLabel={text.any}
      error={values.state === "error" ? text.error : undefined}
      onRetry={none}
      hasMore={loaded && !all}
      onMore={() => setAll(true)}
      loadingMore={false}
    />
  );
}
