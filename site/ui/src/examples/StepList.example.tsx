import { Step, StepList } from "../../../../ui/src/components/StepList";
import { STEPS_TEXT } from "./StepList.spec";
import type { ExampleProps } from "./types";

/** The page StepList: what an answer did so far, one step failed and open. */
export default function StepListExample({ locale }: ExampleProps) {
  const text = STEPS_TEXT[locale];
  return (
    <StepList label={text.label}>
      <Step status="done" title={text.schema} meta={text.schemaMeta} />
      <Step status="failed" title={text.failed}>
        {text.reason}
      </Step>
      <Step status="running" title={text.again} />
      <Step status="waiting" title={text.answer} />
    </StepList>
  );
}
