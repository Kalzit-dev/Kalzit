import { useEffect, useRef } from "react";
import { isReady, useFrameTheme } from "./frameTheme";
import { KitReady } from "./kit";
import { ThemeSelect } from "./ThemeSelect";

/**
 * The theme of the start page's screen: a select above the frame that changes only the frame, so
 * every theme of Kalzit can be seen without changing the page.
 */
export function StageTheme({
  example,
  label,
  names,
}: {
  /** The example whose frame it changes. */
  example: string;
  label: string;
  names: Readonly<Record<string, string>>;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const { theme, choose, resend } = useFrameTheme(frame);
  const again = useRef(resend);
  again.current = resend;

  useEffect(() => {
    frame.current = document.querySelector(`iframe[data-example="${example}"]`);
    const onMessage = (event: MessageEvent) => {
      if (isReady(event, frame.current)) again.current();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [example]);

  const id = `${example}-theme`;
  return (
    <KitReady>
      <span className="s-stage-bar__theme">
        <label className="s-stage-bar__text" htmlFor={id}>
          {label}
        </label>
        <ThemeSelect id={id} value={theme} names={names} onChange={choose} />
      </span>
    </KitReady>
  );
}
