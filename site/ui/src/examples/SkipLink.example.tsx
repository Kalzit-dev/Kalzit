import { useRef } from "react";
import { SkipLink } from "../../../../ui/src/components/SkipLink";
import { SKIP_TEXT } from "./SkipLink.spec";
import type { ExampleProps } from "./types";

/** The page SkipLink: out of sight until Tab reaches it, then it leads past the navigation. */
export default function SkipLinkExample({ locale }: ExampleProps) {
  const text = SKIP_TEXT[locale];
  const content = useRef<HTMLDivElement>(null);
  return (
    <>
      <SkipLink target={content}>{text.skip}</SkipLink>
      <a href="#navigation">{text.before}</a>
      <div ref={content} tabIndex={-1} className="s-pointer-area">
        {text.main}
      </div>
    </>
  );
}
