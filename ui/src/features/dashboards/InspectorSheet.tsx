import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { Splitter } from "../../components/Splitter";
import { useI18n } from "../../i18n/i18n";
import { readEditorLayout, writeEditorLayout } from "./editorLayout";
import "./toolbar.css";

/** The sheet's width in px: its bounds and the width it opens at (--size-drawer, 22rem). */
export const SHEET_MIN = 280;
export const SHEET_MAX = 640;
export const SHEET_DEFAULT = 352;

/**
 * The inspector of the selected panel on wide screens: a column of its own beside the canvas
 * (owner decision 15 Dec, as in Grafana 13), so the dashboard's grid takes the width left beside
 * it and no panel lies under it. The separator at its start sets its width, by pointer or by the
 * arrow keys; each person's width is kept in this browser with the panel editor's splits.
 */
export function InspectorSheet({ userId, children }: { userId: string; children: ReactNode }) {
  const { t } = useI18n();
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => readEditorLayout(userId).inspector ?? SHEET_DEFAULT);
  // On the canvas, whose grid sets the sheet's column; through the CSSOM, which the CSP allows.
  const setOnCanvas = (px: number) => {
    ref.current?.parentElement?.style.setProperty("--dash-sheet", `${px}px`);
  };
  useLayoutEffect(() => {
    const canvas = ref.current?.parentElement;
    canvas?.style.setProperty("--dash-sheet", `${width}px`);
    return () => {
      canvas?.style.removeProperty("--dash-sheet");
    };
  }, [width]);

  function keep(px: number) {
    setWidth(px);
    writeEditorLayout(userId, { ...readEditorLayout(userId), inspector: px });
  }

  return (
    <div ref={ref} className="dash-sheet">
      <Splitter
        orientation="vertical"
        label={t("dashboardTools.inspector.resize")}
        controls={id}
        value={width}
        min={SHEET_MIN}
        max={SHEET_MAX}
        direction={-1}
        onPreview={setOnCanvas}
        onChange={keep}
      />
      {/* data-layout: the layout rules of the e2e checks (e2e/support/layout-rules.ts). */}
      <div className="dash-inspector" id={id} data-layout="sheet">
        {children}
      </div>
    </div>
  );
}
