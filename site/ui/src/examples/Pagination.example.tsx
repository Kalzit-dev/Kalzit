import { useState } from "react";
import { Pagination } from "../../../../ui/src/components/Pagination";
import { PAGE_COUNT, PAGINATION_TEXT } from "./Pagination.spec";
import type { ExampleProps } from "./types";

/** The page Pagination: page by page through a long log, with or without a known page count. */
export default function PaginationExample({ locale, values }: ExampleProps) {
  const [page, setPage] = useState(2);
  const total = values.total === "on";
  return (
    <Pagination
      page={page}
      pageCount={total ? PAGE_COUNT : undefined}
      hasNext={total ? undefined : page < PAGE_COUNT}
      onPrevious={() => setPage((current) => Math.max(1, current - 1))}
      onNext={() => setPage((current) => Math.min(PAGE_COUNT, current + 1))}
      disabled={values.disabled === "on"}
      label={PAGINATION_TEXT[locale].label}
    />
  );
}
