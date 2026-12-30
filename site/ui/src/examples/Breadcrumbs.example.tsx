import { Breadcrumbs } from "../../../../ui/src/components/Breadcrumbs";
import { IconButton } from "../../../../ui/src/components/IconButton";
import { BREADCRUMBS_TEXT } from "./Breadcrumbs.spec";
import type { ExampleProps } from "./types";

/**
 * The page Breadcrumbs: the trail of a dashboard in a folder. The example has no other pages, so
 * the links lead to its own start.
 */
export default function BreadcrumbsExample({ locale, values }: ExampleProps) {
  const text = BREADCRUMBS_TEXT[locale];
  const [first, second, page] = text.crumbs;
  return (
    <Breadcrumbs
      crumbs={[
        { label: first ?? "", link: { to: "/" } },
        { label: second ?? "", link: { to: "/" } },
        { label: page ?? "" },
      ]}
      extra={values.extra === "on" ? <IconButton icon="star" label={text.star} /> : undefined}
    />
  );
}
