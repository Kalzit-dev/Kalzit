import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

interface UnparsedTexts {
  /** Texts kept from an earlier visit, by field, for the fields to start with. */
  restored: Readonly<Record<string, string>>;
  report: (field: string, text: string | null) => void;
}

const NONE: Readonly<Record<string, string>> = {};

/** Without a page that asks, nothing is kept and nothing comes back. */
const UnparsedTextContext = createContext<UnparsedTexts>({
  restored: NONE,
  report: () => undefined,
});

/**
 * Around a query editor: the page hears of every text in it that the query does not hold, since it
 * does not parse or would be refused (a half-written MongoDB stage), and can bring it back.
 * `onText` must be stable.
 */
export function UnparsedText({
  source,
  restored = NONE,
  onText,
  children,
}: {
  source: string;
  restored?: Readonly<Record<string, string>> | undefined;
  onText: (source: string, field: string, text: string | null) => void;
  children: ReactNode;
}) {
  const report = useCallback(
    (field: string, text: string | null) => onText(source, field, text),
    [onText, source],
  );
  const value = useMemo(() => ({ restored, report }), [restored, report]);
  return <UnparsedTextContext value={value}>{children}</UnparsedTextContext>;
}

/** A field's text: the kept one it starts with, where there is one, else `initial`. */
export function useFieldText(field: string, initial: string) {
  const { restored } = useContext(UnparsedTextContext);
  return useState(() => restored[field] ?? initial);
}

/** The text kept for a field, for a field that checks it before it starts with it. */
export function useRestoredText(field: string): string | undefined {
  return useContext(UnparsedTextContext).restored[field];
}

/** Says what a field holds while the query does not (`null` while it does). */
export function useReportUnparsed(field: string, text: string | null): void {
  const { report } = useContext(UnparsedTextContext);
  useEffect(() => {
    if (text === null) {
      return;
    }
    report(field, text);
    return () => report(field, null);
  }, [report, field, text]);
}

/** Marks a field whose text has no place to come back to (a stage that is switched off). */
export const NO_WAY_BACK = "!";
