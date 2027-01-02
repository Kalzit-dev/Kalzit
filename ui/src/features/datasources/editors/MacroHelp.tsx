import { useId, useRef, useState } from "react";
import { Button } from "../../../components/Button";
import { Disclosure } from "../../../components/Disclosure";
import { FieldHint } from "../../../components/Field";
import { Popover } from "../../../components/Popover";
import { type MessageKey, useI18n } from "../../../i18n/i18n";
import "./editors.css";

export interface MacroHelpProps {
  macros: { name: string; help: MessageKey }[];
  lead: MessageKey;
}

function MacroList({ macros, lead }: MacroHelpProps) {
  const { t } = useI18n();
  return (
    <>
      <FieldHint>{t(lead)}</FieldHint>
      <dl className="query-editor__macros">
        {macros.map((macro) => (
          <div key={macro.name}>
            <dt>
              <code>{macro.name}</code>
            </dt>
            <dd>{t(macro.help)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** The macros a query form takes, with what each one becomes, folded away below the editor. */
export function MacroHelp(props: MacroHelpProps) {
  const { t } = useI18n();
  return (
    <div className="query-editor__folded">
      <Disclosure className="query-editor__help" summary={t("datasources.editor.macros")}>
        <MacroList {...props} />
      </Disclosure>
    </div>
  );
}

/** The same behind a button in an editor's foot: it opens over the page and moves nothing. */
export function MacroPopover(props: MacroHelpProps) {
  const { t } = useI18n();
  const id = useId();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        ref={anchorRef}
        variant="ghost"
        size="small"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {t("datasources.editor.macros")}
      </Button>
      <Popover
        id={id}
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        align="start"
        size="wide"
        // Its list may be longer than the room: it scrolls by itself, not the page behind it.
        detached
        title={t("datasources.editor.macros")}
      >
        <MacroList {...props} />
      </Popover>
    </>
  );
}
