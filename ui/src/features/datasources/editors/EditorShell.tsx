import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { EditorFrame } from "../../../components/EditorFrame";
import { FieldHint } from "../../../components/Field";
import { Hint } from "../../../components/Hint";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../../components/ToolbarMenu";
import { useI18n } from "../../../i18n/i18n";
import { usePhone } from "../../../styles/breakpoints";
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
  /** The same as one icon, on a phone where a switch stands beside it. */
  headEndShort?: ReactNode;
  assist?: ReactNode;
  /** What stands first in the foot (on a phone, the time range). */
  footStart?: ReactNode;
}

const FrameContext = createContext<QueryEditorFrameParts | null>(null);

/** The query editors inside stand in one frame, with the page's own parts in its head. */
export function QueryEditorFrame({
  children,
  ...parts
}: QueryEditorFrameParts & { children: ReactNode }) {
  return <FrameContext value={parts}>{children}</FrameContext>;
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
  /** What `foot` holds as menu entries: a phone has no room for the words. */
  footEntries?: readonly ToolbarMenuEntry[] | undefined;
}

const AroundContext = createContext<AroundParts>({});

export function AroundEditor({ children, ...parts }: AroundParts & { children: ReactNode }) {
  return <AroundContext value={parts}>{children}</AroundContext>;
}

interface FrameProps {
  head?: ReactNode;
  foot?: ReactNode;
  footEntries?: readonly ToolbarMenuEntry[] | undefined;
  hint?: ReactNode;
  hintId?: string | undefined;
  macros?: MacroHelpProps | undefined;
  fields?: ReactNode;
  children?: ReactNode;
}

/** Whether a part draws anything: `condition && part` is no part when the condition is false. */
const draws = (part: ReactNode) => part != null && typeof part !== "boolean" && part !== "";

/** The frame of a query editor: read-only always, as every query is. */
export function FramedEditor({
  head: ownHead,
  foot: ownFoot,
  footEntries: ownEntries,
  hint,
  hintId,
  macros,
  fields,
  children,
}: FrameProps) {
  const { t } = useI18n();
  const page = useContext(FrameContext);
  const around = useContext(AroundContext);
  const phone = usePhone();
  const head = ownHead ?? around.head;
  // On a phone the words of the foot go into a menu; a part without entries stays as it is.
  const inMenu = phone ? [...(around.footEntries ?? []), ...(ownEntries ?? [])] : [];
  const foot = phone && ownEntries !== undefined ? undefined : ownFoot;
  const aroundFoot = phone && around.footEntries !== undefined ? undefined : around.foot;
  const start = page?.footStart;
  const offers =
    macros !== undefined || [start, aroundFoot, foot].some(Boolean) || inMenu.length > 0;
  return (
    <EditorFrame
      head={head}
      headEnd={
        phone && draws(head) && page?.headEndShort !== undefined ? page.headEndShort : page?.headEnd
      }
      assist={
        draws(page?.assist) || draws(around.note) ? (
          <div className="query-editor__assist">
            {page?.assist}
            {around.note}
          </div>
        ) : undefined
      }
      fields={fields}
      lead={start}
      foot={
        offers ? (
          <>
            {macros === undefined ? null : <MacroPopover {...macros} />}
            {aroundFoot}
            {foot}
            {inMenu.length === 0 ? null : (
              <ToolbarMenu
                icon="more"
                size="small"
                label={t("datasources.editor.more")}
                entries={inMenu}
              />
            )}
          </>
        ) : undefined
      }
      status={t("datasources.editor.readOnly")}
      // The foot of a phone is one row: the word's icon stands for it.
      statusIcon={phone && offers ? "lock" : undefined}
      help={hint}
      helpId={hintId}
      helpLabel={t("datasources.editor.help")}
    >
      {children}
    </EditorFrame>
  );
}

const PlaceholderContext = createContext<string | undefined>(undefined);

/** What an empty query text says, for the text editor; only in a frame. */
export function useTextPlaceholder(): string | undefined {
  return useContext(PlaceholderContext);
}

/**
 * The text in the frame: as high as its lines up to a limit, and to a higher one while someone
 * writes in it (editors.css). It gets smaller again when the focus leaves the frame. A press that
 * brings or takes the focus changes nothing before it is over: what is under the pointer would
 * move away between press and release, and the click, or the place in the text, would be lost.
 */
function EditorText({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    const text = ref.current;
    const frame = text?.closest(".editor-frame");
    if (text === null || frame == null) {
      return;
    }
    // The frame, and a box that one of its buttons opened, which is drawn at the page's end.
    const inFrame = (to: EventTarget | null) =>
      to instanceof Node &&
      (frame.contains(to) ||
        Array.from(frame.querySelectorAll("[aria-controls]")).some((button) =>
          document.getElementById(button.getAttribute("aria-controls") ?? "")?.contains(to),
        ));
    let pressed = false;
    let timer: number | undefined;
    const settle = () => {
      const active = document.activeElement;
      if (text.contains(active)) {
        setWriting(true);
      } else if (!inFrame(active)) {
        setWriting(false);
      }
    };
    const down = (event: MouseEvent) => {
      // The right button may open the system's menu, and its release is then never told.
      if (event.button > 0) {
        return;
      }
      pressed = true;
      window.clearTimeout(timer);
    };
    const up = () => {
      pressed = false;
      window.clearTimeout(timer);
      // After the click, which follows the release at once.
      timer = window.setTimeout(settle, 0);
    };
    const into = () => {
      if (!pressed) {
        setWriting(true);
      }
    };
    const out = (event: Event) => {
      const to = event instanceof FocusEvent ? event.relatedTarget : null;
      // Another window came to the front: the focus is still here and comes back with this one.
      const away = frame.contains(document.activeElement);
      if (!pressed && !away && !inFrame(to)) {
        setWriting(false);
      }
    };
    // A release outside of the window may never be told.
    const leave = () => {
      pressed = false;
    };
    // On touch the focus moves with the mouse events the browser sends after the finger is up.
    const presses = [
      ["pointerdown", down],
      ["mousedown", down],
      ["pointerup", up],
      ["mouseup", up],
      ["pointercancel", up],
    ] as const;
    text.addEventListener("focusin", into);
    frame.addEventListener("focusout", out);
    window.addEventListener("blur", leave);
    for (const [name, listener] of presses) document.addEventListener(name, listener, true);
    return () => {
      window.clearTimeout(timer);
      text.removeEventListener("focusin", into);
      frame.removeEventListener("focusout", out);
      window.removeEventListener("blur", leave);
      for (const [name, listener] of presses) document.removeEventListener(name, listener, true);
    };
  }, []);
  return (
    <PlaceholderContext value={t("datasources.editor.placeholder")}>
      <div
        ref={ref}
        className={
          writing ? "query-editor__text query-editor__text--writing" : "query-editor__text"
        }
      >
        {children}
      </div>
    </PlaceholderContext>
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
        {children == null ? undefined : <EditorText>{children}</EditorText>}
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
