import { createContext, type ReactNode, useContext } from "react";
import { EditorFrame } from "../../../components/EditorFrame";
import { FieldHint } from "../../../components/Field";
import { Hint } from "../../../components/Hint";
import { useI18n } from "../../../i18n/i18n";
import { MacroHelp, type MacroHelpProps, MacroPopover } from "./MacroHelp";
import "./editors.css";

/*
 * How a query editor stands on its page. The editors hand over their parts (a switch, the text,
 * fields, the hint, the macros); where they go is decided here: one under the other, as the panel
 * and the rule editor have them, or in one frame with a head and a foot (board Explore091, frame
 * 4) on a page that asks for it with `QueryEditorFrame`.
 */

/** What the page itself puts into the frame: the AI buttons and what they open. */
export interface QueryEditorFrameParts {
  headEnd?: ReactNode;
  assist?: ReactNode;
}

const FrameContext = createContext<QueryEditorFrameParts | null>(null);

/** The query editors inside stand in one frame, with the page's own parts in its head. */
export function QueryEditorFrame({
  headEnd,
  assist,
  children,
}: QueryEditorFrameParts & { children: ReactNode }) {
  return <FrameContext value={{ headEnd, assist }}>{children}</FrameContext>;
}

/** Whether the editor stands in a frame, for a part that looks different there. */
export function useInFrame(): boolean {
  return useContext(FrameContext) !== null;
}

/** What GraphModes adds to the frame of the text editor it stands around. */
export interface AroundParts {
  head?: ReactNode;
  /** A message between the head and the text. */
  note?: ReactNode;
  foot?: ReactNode;
}

const AroundContext = createContext<AroundParts>({});

export function AroundEditor({ children, ...parts }: AroundParts & { children: ReactNode }) {
  return <AroundContext value={parts}>{children}</AroundContext>;
}

interface FrameProps {
  head?: ReactNode;
  foot?: ReactNode;
  hint?: ReactNode;
  hintId?: string | undefined;
  macros?: MacroHelpProps | undefined;
  fields?: ReactNode;
  children?: ReactNode;
}

/** Whether a part draws anything: `condition && part` is no part when the condition is false. */
const draws = (part: ReactNode) => part != null && typeof part !== "boolean" && part !== "";

/** The frame of a query editor: read-only always, as every query is. */
export function FramedEditor({ head, foot, hint, hintId, macros, fields, children }: FrameProps) {
  const { t } = useI18n();
  const page = useContext(FrameContext);
  const around = useContext(AroundContext);
  const offers = macros !== undefined || Boolean(around.foot) || Boolean(foot);
  return (
    <EditorFrame
      head={head ?? around.head}
      headEnd={page?.headEnd}
      assist={
        draws(page?.assist) || draws(around.note) ? (
          <div className="query-editor__assist">
            {page?.assist}
            {around.note}
          </div>
        ) : undefined
      }
      fields={fields}
      foot={
        offers ? (
          <>
            {macros === undefined ? null : <MacroPopover {...macros} />}
            {around.foot}
            {foot}
          </>
        ) : undefined
      }
      status={t("datasources.editor.readOnly")}
      help={hint}
      helpId={hintId}
      helpLabel={t("datasources.editor.help")}
    >
      {children}
    </EditorFrame>
  );
}

/** An editor that is mostly one text: the text, with its options before and after it. */
export function TextEditorShell({
  className,
  before,
  head,
  children,
  hint,
  hintId,
  foot,
  options,
  macros,
}: {
  /** A class of the stack, where it is not in a frame. */
  className?: string | undefined;
  /** A choice above the text that is not the head's (GSQL's interpreted or installed). */
  before?: ReactNode;
  /** The source's switch between languages or forms. */
  head?: ReactNode;
  /** The text; left out while another form is shown. */
  children?: ReactNode;
  hint?: ReactNode;
  hintId?: string | undefined;
  /** A button that belongs to the text (insert a template). */
  foot?: ReactNode;
  /** The fields under the text. */
  options?: ReactNode;
  macros?: MacroHelpProps | undefined;
}) {
  if (useInFrame()) {
    const fields =
      draws(before) || draws(options) ? (
        <div className="query-editor">
          {before}
          {options}
        </div>
      ) : undefined;
    return (
      <FramedEditor
        head={head}
        foot={foot}
        hint={hint}
        hintId={hintId}
        macros={macros}
        fields={fields}
      >
        {children == null ? undefined : <div className="query-editor__text">{children}</div>}
      </FramedEditor>
    );
  }
  return (
    <div className={className === undefined ? "query-editor" : `query-editor ${className}`}>
      {before}
      {head}
      {children}
      {hint === undefined ? null : <FieldHint id={hintId}>{hint}</FieldHint>}
      {foot}
      {options}
      {macros === undefined ? null : <MacroHelp {...macros} />}
    </div>
  );
}

/**
 * An editor that is a form. It places its hint and its macros itself (`plain`); in a frame they
 * are in the foot and `plain` is empty.
 */
export function FormEditorShell({
  hint,
  hintId,
  look = "field",
  macros,
  children,
}: {
  hint?: ReactNode;
  hintId?: string | undefined;
  /** How the plain hint looks: a field's, or the quiet line of its own. */
  look?: "field" | "hint";
  macros?: MacroHelpProps | undefined;
  children: (plain: { hint: ReactNode; macros: ReactNode }) => ReactNode;
}) {
  if (useInFrame()) {
    return (
      <FramedEditor
        hint={hint}
        hintId={hintId}
        macros={macros}
        fields={children({ hint: null, macros: null })}
      />
    );
  }
  return children({
    hint:
      hint === undefined ? null : look === "hint" ? (
        <Hint id={hintId}>{hint}</Hint>
      ) : (
        <FieldHint id={hintId}>{hint}</FieldHint>
      ),
    macros: macros === undefined ? null : <MacroHelp {...macros} />,
  });
}
