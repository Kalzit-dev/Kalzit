import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/i18n";
import { writeClipboard } from "../lib/clipboard";
import { showErrorToast, showToast } from "../lib/toasts";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { useScrollStop } from "./useScrollStop";
import "./codeBlock.css";

export interface CodeBlockProps {
  /** The code as it is shown and copied, line breaks and all. */
  code: string;
  /** Its language in words ("SQL"), shown before the caption. */
  language?: string | undefined;
  /** What it is ("Abfrage"); names the block for a screen reader. */
  caption?: ReactNode;
  /** The id of a label that stands outside; without a caption one of the two names the block. */
  labelledBy?: string | undefined;
  /** Shows the button that copies the code, by this name ("Abfrage kopieren"). */
  copyLabel?: string | undefined;
  /** Long lines wrap (default); off, the block scrolls sideways. */
  wrap?: boolean;
  /** Shows no more lines than this. What happens with the rest is `rest`. */
  maxLines?: number | undefined;
  /** `button` (default) unfolds the whole code; `scroll` scrolls inside, for a dialog. */
  rest?: "button" | "scroll";
  /** The words of that button; by default "Show all" and "Show less". */
  moreLabel?: string | undefined;
  /** The words of the button that folds the code back to `maxLines`. */
  lessLabel?: string | undefined;
  /** Buttons at the end of the head, before Copy. */
  actions?: ReactNode;
}

/**
 * Code to read and copy (board Ask091, K6): a query, a snippet. The text is never translated and
 * never read out by itself; a block that scrolls is a tab stop with its name.
 */
export function CodeBlock({
  code,
  language,
  caption,
  labelledBy,
  copyLabel,
  wrap = true,
  maxLines,
  rest = "button",
  moreLabel,
  lessLabel,
  actions,
}: CodeBlockProps) {
  const { t } = useI18n();
  const id = useId();
  const [whole, setWhole] = useState(false);
  const head = language !== undefined || caption !== undefined;
  const name = labelledBy ?? (head ? `${id}-name` : undefined);
  const { ref, wide, tall, stop } = useScrollStop({
    text: true,
    ...(name === undefined ? {} : { name: { labelledBy: name } }),
  });
  const boxRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    boxRef.current?.style.setProperty(
      "--code-lines",
      maxLines === undefined ? null : `${maxLines}`,
    );
  }, [maxLines]);
  const limited = maxLines !== undefined && !whole;
  const folds = maxLines !== undefined && rest === "button";
  // Counted, and where lines wrap measured too: a few long ones become many. Width never counts.
  const cut = folds && limited && ((wrap && tall) || code.split("\n").length > maxLines);
  const classes = [
    "code-block__code",
    wrap ? "code-block__code--wrap" : null,
    limited ? "code-block__code--limited" : null,
    cut ? "code-block__code--cut" : null,
  ]
    .filter((part) => part !== null)
    .join(" ");

  async function copy() {
    if (await writeClipboard(code)) {
      showToast({ message: t("common.code.copied") });
    } else {
      showErrorToast(t("common.code.copyFailed"));
    }
  }

  return (
    <figure ref={boxRef} className="code-block" aria-labelledby={name}>
      {head || copyLabel !== undefined || actions !== undefined ? (
        <figcaption className="code-block__head">
          <span id={`${id}-name`} className="code-block__name">
            {language === undefined ? null : <span translate="no">{language}</span>}
            {language !== undefined && caption !== undefined ? " · " : null}
            {caption}
          </span>
          {actions}
          {copyLabel === undefined ? null : (
            <IconButton icon="copy" label={copyLabel} onClick={() => void copy()} />
          )}
        </figcaption>
      ) : null}
      <pre
        ref={ref}
        id={`${id}-code`}
        className={classes}
        translate="no"
        // Cut off is no box to scroll down: the button below shows the rest. Sideways it still is.
        {...(cut && !wide ? {} : stop)}
      >
        {code}
      </pre>
      {folds && (cut || whole) ? (
        <div className="code-block__foot">
          <Button
            variant="ghost"
            size="small"
            aria-expanded={whole}
            aria-controls={`${id}-code`}
            onClick={() => setWhole(!whole)}
          >
            {whole ? (lessLabel ?? t("common.code.less")) : (moreLabel ?? t("common.code.more"))}
          </Button>
        </div>
      ) : null}
    </figure>
  );
}
