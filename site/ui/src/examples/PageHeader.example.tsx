import { BackLink } from "../../../../ui/src/components/BackLink";
import { Button } from "../../../../ui/src/components/Button";
import { PageHeader } from "../../../../ui/src/components/PageHeader";
import { PAGE_HEADER_TEXT } from "./PageHeader.spec";
import type { ExampleProps } from "./types";

const none = () => undefined;

/** The page PageHeader: the head of the members page, with one main action. */
export default function PageHeaderExample({ locale, values }: ExampleProps) {
  const text = PAGE_HEADER_TEXT[locale];
  return (
    <PageHeader
      back={values.back === "on" ? <BackLink link={{ to: "/" }}>{text.back}</BackLink> : undefined}
      title={text.title}
      lead={text.lead}
      help={<a href="#handbook">{text.help}</a>}
      menu={
        values.menu === "on"
          ? [
              { key: "export", label: text.export, icon: "download", onSelect: none },
              { key: "copy", label: text.copy, icon: "copy", onSelect: none },
            ]
          : undefined
      }
      action={<Button variant="primary">{text.invite}</Button>}
    />
  );
}
