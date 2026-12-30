import { Button } from "../../../../ui/src/components/Button";
import { Page, PageActions } from "../../../../ui/src/components/Page";
import { PAGE_TEXT } from "./Page.spec";
import type { ExampleProps } from "./types";

/** The page Page: a heading with its lead line, the page's action on the right, the content. */
export default function PageExample({ locale, values }: ExampleProps) {
  const text = PAGE_TEXT[locale];
  return (
    <Page title={text.title} {...(values.lead === "on" ? { lead: text.lead } : {})}>
      <PageActions>
        <Button variant="primary" icon="plus">
          {text.add}
        </Button>
      </PageActions>
      <p>{text.body}</p>
    </Page>
  );
}
