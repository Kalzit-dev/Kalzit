import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useI18n } from "../../../i18n/i18n";
import { isComposingKey } from "../../../lib/ime";
import { useEscapeLayer } from "../../../lib/layers";
import { matchesShortcut } from "../../../shortcuts/registry";
import type { CompletionResult } from "./completion";
import { useTextPlaceholder } from "./EditorShell";
import {
  type Token,
  tokenizeAql,
  tokenizeCypher,
  tokenizeFlux,
  tokenizeGremlin,
  tokenizeGsql,
  tokenizeJson,
  tokenizeLogql,
  tokenizeLucene,
  tokenizePromql,
  tokenizeSql,
  tokenizeSqlpp,
} from "./syntax";
import "./editors.css";

export type CodeLanguage =
  | "sql"
  | "promql"
  | "logql"
  | "flux"
  | "json"
  | "cypher"
  | "gsql"
  | "lucene"
  | "aql"
  | "gremlin"
  | "sqlpp";

/**
 * The contract every query text editor implements. Query editors depend on this, not on an
 * editor library: `CodeMirrorEditor` and the plain text area below both take these props.
 */
export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: CodeLanguage;
  /** Accessible name of the text field. */
  label: string;
  /** Id of a hint that describes the field (shortcuts, macros). */
  describedBy?: string;
  /** Completions at the cursor; `explicit` when the user asked with Ctrl+Space. */
  complete?: (text: string, cursor: number, explicit: boolean) => CompletionResult | null;
  /** Ctrl+Enter (Cmd+Enter on macOS). */
  onRun?: () => void;
  rows?: number;
  /** What stands in the empty text. */
  placeholder?: string | undefined;
}

const TOKENIZERS: Record<CodeLanguage, (text: string) => Token[]> = {
  sql: tokenizeSql,
  promql: tokenizePromql,
  logql: tokenizeLogql,
  flux: tokenizeFlux,
  json: tokenizeJson,
  cypher: tokenizeCypher,
  gsql: tokenizeGsql,
  lucene: tokenizeLucene,
  aql: tokenizeAql,
  gremlin: tokenizeGremlin,
  sqlpp: tokenizeSqlpp,
};

/**
 * Plain editor: a text area over a highlighted copy of its text. The text area keeps every
 * native behavior (undo, selection, input methods, screen readers); the layer behind it only
 * colors the same characters, which is why both share font, padding and wrapping exactly.
 */
function TextareaCodeEditor({
  value,
  onChange,
  language,
  label,
  describedBy,
  complete,
  onRun,
  rows = 6,
  placeholder,
}: CodeEditorProps): ReactNode {
  const { t } = useI18n();
  const listId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  const pendingCursor = useRef<number | null>(null);
  const [completion, setCompletion] = useState<CompletionResult | null>(null);
  const [active, setActive] = useState(0);
  const open = completion !== null;

  useEscapeLayer(open, () => setCompletion(null));

  useLayoutEffect(() => {
    const cursor = pendingCursor.current;
    const textarea = textareaRef.current;
    if (cursor !== null && textarea !== null) {
      pendingCursor.current = null;
      textarea.setSelectionRange(cursor, cursor);
    }
  });

  function suggest(text: string, cursor: number, explicit: boolean) {
    const result = complete?.(text, cursor, explicit) ?? null;
    setCompletion(result);
    setActive(0);
  }

  function accept(index: number) {
    const option = completion?.options[index];
    if (completion === null || option === undefined) {
      return;
    }
    const next = value.slice(0, completion.from) + option.label + value.slice(completion.to);
    pendingCursor.current = completion.from + option.label.length;
    setCompletion(null);
    onChange(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter and Tab confirm an input method composition; they must not pick a suggestion.
    if (isComposingKey(event)) {
      return;
    }
    if (matchesShortcut("explore.run", event)) {
      event.preventDefault();
      setCompletion(null);
      onRun?.();
      return;
    }
    if (matchesShortcut("editor.suggest", event)) {
      event.preventDefault();
      suggest(value, event.currentTarget.selectionStart, true);
      return;
    }
    if (completion === null) {
      return;
    }
    const count = completion.options.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      accept(active);
    }
  }

  function syncScroll() {
    const textarea = textareaRef.current;
    const highlight = highlightRef.current;
    if (textarea !== null && highlight !== null) {
      highlight.scrollTop = textarea.scrollTop;
      highlight.scrollLeft = textarea.scrollLeft;
    }
  }

  // Keyed by offset: a token has no identity beyond where it starts in the text.
  const spans: ReactNode[] = [];
  let offset = 0;
  for (const token of TOKENIZERS[language](value)) {
    spans.push(
      <span key={offset} className={`code-token code-token--${token.kind}`}>
        {token.text}
      </span>,
    );
    offset += token.text.length;
  }
  const activeId = open ? `${listId}-${active}` : undefined;

  return (
    <div className="code-editor">
      <pre className="code-editor__highlight" ref={highlightRef} aria-hidden="true">
        {spans}
        {/* A trailing line break keeps the last empty line as tall as in the text area. */}
        {"\n"}
      </pre>
      <textarea
        ref={textareaRef}
        className="code-editor__input"
        value={value}
        rows={rows}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        aria-label={label}
        aria-describedby={describedBy}
        aria-autocomplete={complete === undefined ? undefined : "list"}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={activeId}
        onChange={(event) => {
          const text = event.currentTarget.value;
          onChange(text);
          suggest(text, event.currentTarget.selectionStart, false);
        }}
        onKeyDown={onKeyDown}
        onScroll={syncScroll}
        onBlur={() => setCompletion(null)}
      />
      {completion === null ? null : (
        <div
          className="code-editor__completions"
          id={listId}
          role="listbox"
          aria-label={t("datasources.editor.suggestions")}
        >
          {completion.options.map((option, index) => (
            <div
              key={`${option.kind}:${option.label}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className="code-editor__option"
              tabIndex={-1}
              // Chosen on pointer down, which also keeps focus in the text area.
              onPointerDown={(event) => {
                event.preventDefault();
                accept(index);
              }}
            >
              <span className="code-editor__option-label">{option.label}</span>
              <span className="code-editor__option-kind">
                {option.detail ?? t(`datasources.editor.kind.${option.kind}`)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * CodeMirror measures text with Range.getClientRects, which only a browser with layout has; in
 * jsdom (the tests) the plain editor stays.
 */
const HAS_LAYOUT =
  typeof Range !== "undefined" && typeof Range.prototype.getClientRects === "function";

type EditorModule = { default: (props: CodeEditorProps) => ReactNode };
let loaded: EditorModule | null = null;
let loading: Promise<EditorModule> | null = null;

/**
 * Starts loading CodeMirror, for pages that are about to show a query editor (Explore, edit
 * mode). Loaded in time, the editor appears directly instead of replacing the plain one while
 * someone types in it.
 */
export function preloadCodeEditor(): Promise<EditorModule> | null {
  if (!HAS_LAYOUT) {
    return null;
  }
  loading ??= import("./CodeMirrorEditor").then((module) => {
    loaded = { default: module.CodeMirrorEditor };
    return loaded;
  });
  return loading;
}

/**
 * Whether the query editor has its final form (or failed to load and stays the plain one), for
 * what stands below it: the plain editor in its place meanwhile may wrap its lines elsewhere.
 */
export function useCodeEditorSettled(): boolean {
  const [settled, setSettled] = useState(!HAS_LAYOUT || loaded !== null);
  useEffect(() => {
    if (settled) return;
    let live = true;
    const done = () => {
      if (live) setSettled(true);
    };
    preloadCodeEditor()?.then(done, done);
    return () => {
      live = false;
    };
  }, [settled]);
  return settled;
}

/**
 * The query text editor: CodeMirror 6 in browsers, the plain text area while it loads, when it
 * could not be loaded and where there is no layout. All take the same props.
 *
 * CodeMirror loads with the first query editor, so the start bundle does not carry it. It takes
 * the text area's place when it arrives; suspended through React's `lazy`, it would be held back
 * for up to 300 ms (`FALLBACK_THROTTLE_MS`) after that.
 */
export function CodeEditor(given: CodeEditorProps): ReactNode {
  const placeholder = useTextPlaceholder();
  const props = { ...given, placeholder: given.placeholder ?? placeholder };
  const [ready, setReady] = useState(loaded);
  const waiting = HAS_LAYOUT && ready === null;
  useLayoutEffect(() => {
    if (!waiting) return;
    let live = true;
    preloadCodeEditor()?.then(
      (module) => {
        if (live) setReady(module);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [waiting]);
  if (ready !== null) {
    const Editor = ready.default;
    return <Editor {...props} />;
  }
  // As many rows as lines, so the editor that takes its place is as high.
  return waiting ? (
    <TextareaCodeEditor {...props} rows={props.value.split("\n").length} />
  ) : (
    <TextareaCodeEditor {...props} />
  );
}
