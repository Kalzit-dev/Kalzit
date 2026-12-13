import { Button } from "../../../../ui/src/components/Button";
import { Notice } from "../../../../ui/src/components/Notice";
import { NOTICE_TEXT, type NoticeKey } from "./Notice.spec";
import type { ExampleProps } from "./types";

/** The page Notice: a message in the page, in its tone, with an action at the end. */
export default function NoticeExample({ locale, values }: ExampleProps) {
  const text = NOTICE_TEXT[locale];
  const tone = (values.tone ?? "info") as NoticeKey;
  return (
    <Notice
      tone={tone}
      actions={values.actions === "on" ? <Button>{text.action}</Button> : undefined}
    >
      {text[tone]}
    </Notice>
  );
}
