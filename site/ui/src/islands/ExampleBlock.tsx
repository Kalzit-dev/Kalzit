import { useEffect, useRef, useState } from "react";
import { NativeSelect } from "../../../../ui/src/components/Field";
import { SegmentedControl } from "../../../../ui/src/components/SegmentedControl";
import { EXAMPLES } from "../examples/registry";
import { defaults, fullCode } from "../examples/types";
import type { Locale } from "../i18n/routes";
import { KitReady } from "./kit";
import { CHOICES, type Choice, shownTheme, THEME_EVENT } from "./themeChoice";

export interface ExampleBlockText {
  view: string;
  example: string;
  code: string;
  width: string;
  free: string;
  narrow: string;
  theme: string;
  themes: Record<string, string>;
  failed: string;
  reload: string;
  caption: string;
}

export interface ExampleBlockProps {
  /** The example's address name (`button`). */
  name: string;
  locale: Locale;
  /** The frame's accessible name. */
  title: string;
  text: ExampleBlockText;
  /** The id of the code line under the block, which follows the options. */
  codeId: string;
}

const VARIANTS = CHOICES.filter(
  (choice): choice is Exclude<Choice, "system"> => choice !== "system",
);

/** Sends a message to the example in a frame, at the site's own origin only. */
function send(frame: HTMLIFrameElement | null, message: Record<string, unknown>) {
  frame?.contentWindow?.postMessage(message, window.location.origin);
}

/** Below this width the options are select fields and the width option is gone (board, frame 6). */
const NARROW = "(max-width: 47.99rem)";

/**
 * The live example of a component page with its controls (board UiSite, frames 4 to 6): Example
 * or Code, the frame's width (free or a real 360), its own theme, and the options that set the
 * real component's props. The options reach the example page as a message; the code line under
 * the block follows them. Without JavaScript none of this shows: the page keeps its code and props.
 */
export function ExampleBlock({ name, locale, title, text, codeId }: ExampleBlockProps) {
  const spec = EXAMPLES.get(name)?.spec;
  const frame = useRef<HTMLIFrameElement>(null);
  const [values, setValues] = useState<Record<string, string>>(() =>
    spec === undefined ? {} : defaults(spec),
  );
  const [view, setView] = useState<"example" | "code">("example");
  const [width, setWidth] = useState<"free" | "360">("free");
  const [theme, setTheme] = useState<Exclude<Choice, "system">>(() => shownTheme());
  const [own, setOwn] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  const latest = useRef({ values, theme, own });
  latest.current = { values, theme, own };

  const post = (message: Record<string, unknown>) => send(frame.current, message);

  // The values and an own theme go to the example whenever it (re)loads and when they change.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { source?: string; kind?: string } | null;
      if (data?.source !== "kalzit-ui-example" || data.kind !== "ready") return;
      send(frame.current, { kind: "options", values: latest.current.values });
      if (latest.current.own) {
        send(frame.current, { kind: "theme", choice: latest.current.theme, own: true });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // The page's code block shows the code line, or with “Code” the whole code with its imports.
  useEffect(() => {
    send(frame.current, { kind: "options", values });
    const line = document.getElementById(codeId);
    if (line === null || spec?.code === undefined) return;
    line.textContent = view === "code" ? fullCode(spec, values, locale) : spec.code(values, locale);
  }, [values, view, codeId, locale, spec]);

  // The theme field shows the site's theme until one is chosen here.
  useEffect(() => {
    const follow = () => {
      if (!latest.current.own) setTheme(shownTheme());
    };
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    window.addEventListener(THEME_EVENT, follow);
    window.addEventListener("storage", follow);
    media.addEventListener("change", follow);
    return () => {
      window.removeEventListener(THEME_EVENT, follow);
      window.removeEventListener("storage", follow);
      media.removeEventListener("change", follow);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia(NARROW);
    const change = () => setNarrow(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  if (spec === undefined) return null;
  const params = new URLSearchParams({ lang: locale });
  const options = spec.options ?? [];
  const id = `example-${name}`;

  const chooseTheme = (choice: string) => {
    const variant = VARIANTS.find((entry) => entry === choice);
    if (variant === undefined) return;
    setTheme(variant);
    setOwn(true);
    if (frame.current !== null) frame.current.dataset.ownTheme = variant;
    post({ kind: "theme", choice: variant, own: true });
  };

  return (
    <KitReady>
      <div className="s-example-bar">
        <SegmentedControl
          size="small"
          label={text.view}
          value={view}
          options={[
            { value: "example", label: text.example },
            { value: "code", label: text.code },
          ]}
          onChange={setView}
        />
        {narrow ? null : (
          <div className="s-example-bar__item">
            <span className="s-example-bar__label" id={`${id}-width`}>
              {text.width}
            </span>
            <SegmentedControl
              size="small"
              labelledBy={`${id}-width`}
              value={width}
              options={[
                { value: "free", label: text.free },
                { value: "360", label: text.narrow },
              ]}
              onChange={setWidth}
            />
          </div>
        )}
        <div className="s-example-bar__item s-example-bar__end">
          <label className="s-example-bar__label" htmlFor={`${id}-theme`}>
            {text.theme}
          </label>
          <NativeSelect
            id={`${id}-theme`}
            value={theme}
            onChange={(event) => chooseTheme(event.target.value)}
          >
            {VARIANTS.map((variant) => (
              <option key={variant} value={variant}>
                {text.themes[variant] ?? variant}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="s-example-host" hidden={view !== "example"}>
        <div
          className={
            width === "360" && !narrow ? "s-example-width s-example-width--360" : "s-example-width"
          }
        >
          <iframe
            ref={frame}
            className="s-example"
            src={`/example/${name}/?${params}`}
            title={title}
            height={spec.height}
            data-example={name}
            data-height={spec.height}
          />
          <div className="s-example-failed" data-example-failed={name} role="status" hidden>
            <p>{text.failed}</p>
            <button
              type="button"
              className="s-button s-button--quiet"
              onClick={(event) => {
                const box = event.currentTarget.parentElement;
                if (box !== null) box.hidden = true;
                frame.current?.contentWindow?.location.reload();
              }}
            >
              {text.reload}
            </button>
          </div>
        </div>
        <p className="s-example-caption">{text.caption}</p>
      </div>
      {options.length > 0 ? (
        <div
          className={narrow ? "s-example-options s-example-options--narrow" : "s-example-options"}
        >
          {options.map((option) => {
            const labelId = `${id}-${option.id}`;
            const choices = option.values.map((entry) => ({
              value: entry.value,
              label: entry.label?.[locale] ?? entry.value,
            }));
            const value = values[option.id] ?? option.default;
            const set = (next: string) =>
              setValues((current) => ({ ...current, [option.id]: next }));
            return narrow ? (
              <div key={option.id} className="s-example-options__item">
                <label className="s-example-bar__label" htmlFor={labelId}>
                  {option.label[locale]}
                </label>
                <NativeSelect
                  id={labelId}
                  value={value}
                  onChange={(event) => set(event.target.value)}
                >
                  {choices.map((choice) => (
                    <option key={choice.value} value={choice.value}>
                      {choice.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : (
              <div key={option.id} className="s-example-options__item">
                <span className="s-example-bar__label" id={labelId}>
                  {option.label[locale]}
                </span>
                <SegmentedControl
                  size="small"
                  labelledBy={labelId}
                  value={value}
                  options={choices}
                  onChange={set}
                />
              </div>
            );
          })}
        </div>
      ) : null}
    </KitReady>
  );
}
