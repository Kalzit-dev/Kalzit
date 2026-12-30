import {
  NextStepButton,
  NextStepContent,
  nextStepClass,
} from "../../../../ui/src/components/NextStep";
import { NEXT_STEP_TEXT } from "./NextStep.spec";
import type { ExampleProps } from "./types";

/** The page NextStep: two ways to go on after setup, one a button and one a link. */
export default function NextStepExample({ locale, values }: ExampleProps) {
  const text = NEXT_STEP_TEXT[locale];
  return (
    <div className="s-stack">
      <NextStepButton
        icon="explore"
        title={text.explore}
        text={text.exploreText}
        loading={values.loading === "on"}
        onClick={() => undefined}
      />
      <a href="#members" className={nextStepClass}>
        <NextStepContent icon="members" title={text.invite} text={text.inviteText} />
      </a>
    </div>
  );
}
