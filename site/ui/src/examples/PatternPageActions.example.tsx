import { Button } from "../../../../ui/src/components/Button";
import { Card } from "../../../../ui/src/components/Card";
import { Page, PageActions } from "../../../../ui/src/components/Page";
import { PATTERN_PAGE_ACTIONS_TEXT } from "./PatternPageActions.spec";
import type { ExampleProps } from "./types";

/** Pattern Page header actions: no loose row of buttons under the title. */
export default function PatternPageActions({ locale }: ExampleProps) {
  const text = PATTERN_PAGE_ACTIONS_TEXT[locale];
  return (
    <Page title={text.title} lead={text.lead}>
      <PageActions>
        <Button variant="primary" icon="plus">
          {text.add}
        </Button>
      </PageActions>
      <Card title={text.card} headerEnd={<Button size="small">{text.test}</Button>} padded>
        <p>{text.text}</p>
      </Card>
    </Page>
  );
}
