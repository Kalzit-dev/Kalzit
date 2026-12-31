import type { ReactNode } from "react";
import "./factList.css";

export interface Fact {
  /** What it is about ("Datenquelle"); unique in the list. */
  term: string;
  /** What it says: words, a number, a link. */
  value: ReactNode;
}

export interface FactListProps {
  /** The facts, in the order they are read. */
  items: readonly Fact[];
  /** `aligned` (default) keeps the values in a column, on a phone under their terms; `stacked` always. */
  columns?: "aligned" | "stacked";
  /** `small` (default) under an answer or in a line that unfolds; `medium` as the page's own text. */
  size?: "small" | "medium";
}

/**
 * Facts as terms and values (board Ask091, K7): the model and where data goes, what an answer
 * read. A real `dl`, so a screen reader reads each value with its term.
 */
export function FactList({ items, columns = "aligned", size = "small" }: FactListProps) {
  return (
    <dl className={`fact-list fact-list--${columns} fact-list--${size}`}>
      {items.map(({ term, value }) => (
        <div key={term} className="fact-list__item">
          <dt className="fact-list__term">{term}</dt>
          <dd className="fact-list__value">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
