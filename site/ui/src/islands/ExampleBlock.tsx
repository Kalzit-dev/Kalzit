import { useEffect, useRef, useState } from "react";
import { NativeSelect } from "../../../../ui/src/components/Field";
import { SegmentedControl } from "../../../../ui/src/components/SegmentedControl";
import { EXAMPLES } from "../examples/registry";
import { defaults, fullCode } from "../examples/types";
import type { Locale } from "../i18n/routes";
import { isReady, send, useFrameTheme } from "./frameTheme";
import { KitReady } from "./kit";
import { ThemeSelect } from "./ThemeSelect";

export interface ExampleBlockText {
  width: string;
  free: string;
  narrow: string;
  theme: string;
  themes: Record<string, string>;
  failed: string;
  reload: string;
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

/** Below this width the options are select fields and the width option is gone (board, frame 6). */
const NARROW = "(max-width: 47.99rem)";

/**
 * The live example of a component page: the example in its frame, and under it the options that set
 * the real component's props, the frame's width (free or a real 360) and its own theme. The
 * options reach the example page as a message; the code under the block follows them. Without
 * JavaScript none of this shows: the page keeps its code and props.
 */
export function ExampleBlock({ name, locale, title, text, codeId }: ExampleBlockProps) {
  const spec = EXAMPLES.get(name)?.spec;
  const frame = useRef<HTMLIFrameElement>(null);
  const [values, setValues] = useState<Record<string, string>>(() =>
    spec === undefined ? {} : defaults(spec),
  );
  const [width, setWidth] = useState<"free" | "360">("free");
  const { theme, choose, resend } = useFrameTheme(frame);
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  const latest = useRef({ values, resend });
  latest.current = { values, resend };

  // The values and an own theme go to the example whenever it (re)loads and when they change.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isReady(event, frame.current)) return;
      send(frame.current, { kind: "options", values: latest.current.values });
      latest.current.resend();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // The code under the block follows the options.
  useEffect(() => {
    send(frame.current, { kind: "options", values });
    const code = document.getElementById(codeId);
    if (code === null || spec?.code === undefined) return;
    code.textContent = fullCode(spec, values, locale);
  }, [values, codeId, locale, spec]);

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

  const widths = [
    { value: "free", label: text.free },
    { value: "360", label: text.narrow },
  ] as const;

  return (
    <KitReady>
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
      <div className={narrow ? "s-example-options s-example-options--narrow" : "s-example-options"}>
        {options.map((option) => {
          const labelId = `${id}-${option.id}`;
          const choices = option.values.map((entry) => ({
            value: entry.value,
            label: entry.label?.[locale] ?? entry.value,
          }));
          const value = values[option.id] ?? option.default;
          const set = (next: string) => setValues((current) => ({ ...current, [option.id]: next }));
          return narrow ? (
            <div key={option.id} className="s-example-options__item">
              <label className="s-example-options__label" htmlFor={labelId}>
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
              <span className="s-example-options__label" id={labelId}>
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
        {narrow ? null : (
          <div className="s-example-options__item">
            <span className="s-example-options__label" id={`${id}-width`}>
              {text.width}
            </span>
            <SegmentedControl
              size="small"
              labelledBy={`${id}-width`}
              value={width}
              options={widths}
              onChange={setWidth}
            />
          </div>
        )}
        <div className="s-example-options__item">
          <label className="s-example-options__label" htmlFor={`${id}-theme`}>
            {text.theme}
          </label>
          <ThemeSelect
            id={`${id}-theme`}
            value={theme}
            names={text.themes}
            onChange={choose}
          />
        </div>
      </div>
    </KitReady>
  );
}
