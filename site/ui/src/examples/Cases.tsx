import type { ReactNode } from "react";

/**
 * The cases of a variants example: each case with its name under it, in code, the way the
 * page's Variants section names them (board UiSite, frame 4). Only the stage's layout; the
 * components keep the kit's look.
 */
export function Cases({ children }: { children: ReactNode }) {
  return <ul className="s-cases">{children}</ul>;
}

export function Case({ name, children }: { name: string; children: ReactNode }) {
  return (
    <li className="s-case">
      <div className="s-case__show">{children}</div>
      <code className="s-case__name">{name}</code>
    </li>
  );
}
