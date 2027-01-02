import type { ReactNode } from "react";
import { FieldError } from "./Field";
import { Hint } from "./Hint";
import { Icon, type IconName } from "./Icon";
import { Toggletip } from "./Toggletip";
import "./editorFrame.css";

export interface EditorFrameProps {
  /** What the text is written in: the source's own switch ("Pattern | Cypher"). */
  head?: ReactNode;
  /** Actions at the head's end (Explain, Draft). */
  headEnd?: ReactNode;
  /** What those actions open: a part between the head and the text. */
  assist?: ReactNode;
  /** The text field, edge to edge. It draws no frame of its own: its focus is the frame's line. */
  children?: ReactNode;
  /** Form fields under the text, or instead of it, with the frame's inset; each keeps its own focus. */
  fields?: ReactNode;
  /** Why the text cannot be used; the frame shows it. The field points at it with `errorId`. */
  error?: ReactNode;
  /** The id of the error line, for the editor's `aria-describedby`. */
  errorId?: string | undefined;
  /** What stands first in the foot and gets shorter where a phone's one row is full. */
  lead?: ReactNode;
  /** Quiet actions at the start of the foot (macros, open as a pattern). */
  foot?: ReactNode;
  /** A word or two at the foot's end ("Read-only"). */
  status?: ReactNode;
  /** Draws the status as this icon alone, with the status as its name: where the foot is narrow. */
  statusIcon?: IconName | undefined;
  /** The lasting explanation of the editor, behind an info button after the status. */
  help?: ReactNode;
  /** The name of that button ("Editor help"). */
  helpLabel?: string | undefined;
  /** The help's id, for the text field's `aria-describedby`: read without opening it. */
  helpId?: string | undefined;
}

/**
 * One frame around an editor and what belongs to it (board Explore091, K4): a head only where
 * there is something to choose or do, the text or a form, and a foot with what the source offers,
 * its state and the help. Messages that keep a query from running stand above the frame, not in
 * its help.
 */
export function EditorFrame({
  head,
  headEnd,
  assist,
  children,
  fields,
  error,
  errorId,
  lead,
  foot,
  status,
  statusIcon,
  help,
  helpLabel = "",
  helpId,
}: EditorFrameProps) {
  const has = (part: ReactNode) => part !== undefined && part !== null && part !== false;
  return (
    <div className="editor-frame">
      {has(head) || has(headEnd) ? (
        <div className="editor-frame__head">
          <div className="editor-frame__switch">{head}</div>
          {has(headEnd) ? <div className="editor-frame__actions">{headEnd}</div> : null}
        </div>
      ) : null}
      {has(assist) ? <div className="editor-frame__assist">{assist}</div> : null}
      {has(children) ? <div className="editor-frame__text">{children}</div> : null}
      {has(fields) ? <div className="editor-frame__fields">{fields}</div> : null}
      {has(error) ? (
        <div className="editor-frame__error">
          <FieldError id={errorId} announce={false}>
            {error}
          </FieldError>
        </div>
      ) : null}
      {has(lead) || has(foot) || has(status) || has(help) ? (
        <div className="editor-frame__foot">
          <div className="editor-frame__offers">
            {has(lead) ? <span className="editor-frame__lead">{lead}</span> : null}
            {foot}
          </div>
          {has(status) ? (
            <Hint className="editor-frame__status">
              {statusIcon === undefined ? (
                status
              ) : (
                <span title={typeof status === "string" ? status : undefined}>
                  <Icon name={statusIcon} />
                  <span className="visually-hidden">{status}</span>
                </span>
              )}
            </Hint>
          ) : null}
          {has(help) ? (
            <Toggletip label={helpLabel} align="end" id={helpId}>
              {help}
            </Toggletip>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
